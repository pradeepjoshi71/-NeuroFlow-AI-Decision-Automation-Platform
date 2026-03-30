import Fastify from "fastify";
import cors from "@fastify/cors";

import type { UsageEventRequest } from "@neuroflow/contracts";
import { NEUROFLOW_KAFKA_TOPICS, type AuditLogEventPayload } from "@neuroflow/events";
import { KafkaConsumerRunner, loadKafkaRuntimeConfig } from "@neuroflow/messaging";
import { attachFastifyRequestMetrics, buildHealthPayload } from "@neuroflow/observability";

import { loadConfig, type UsageServiceConfig } from "./config";
import { UsageRepository } from "./repository";

function hasInternalToken(value: string | string[] | undefined, expected: string): boolean {
  return typeof value === "string" && value === expected;
}

function requireString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function normalizeUsageEvent(input: unknown): UsageEventRequest | null {
  const payload = asRecord(input);
  const organizationId = requireString(payload.organizationId);
  const actorType = requireString(payload.actorType);
  const actorId = requireString(payload.actorId);
  const service = requireString(payload.service);
  const operation = requireString(payload.operation);
  const units =
    typeof payload.units === "number" && Number.isFinite(payload.units)
      ? payload.units
      : Number.NaN;

  if (!organizationId || !actorType || !actorId || !service || !operation || Number.isNaN(units)) {
    return null;
  }

  return {
    organizationId,
    actorType: actorType as UsageEventRequest["actorType"],
    actorId,
    service,
    operation,
    units,
    metadata: asRecord(payload.metadata),
  };
}

function normalizeAuditLogEvent(input: unknown): AuditLogEventPayload | null {
  const payload = asRecord(input);
  const actorType = requireString(payload.actorType);
  const actorId = requireString(payload.actorId);
  const action = requireString(payload.action);
  const outcome = requireString(payload.outcome);
  const resourceType = requireString(payload.resourceType);

  if (!actorType || !actorId || !action || !outcome || !resourceType) {
    return null;
  }

  return {
    organizationId: requireString(payload.organizationId),
    actorType: actorType as AuditLogEventPayload["actorType"],
    actorId,
    action,
    outcome: outcome as AuditLogEventPayload["outcome"],
    resourceType,
    resourceId: requireString(payload.resourceId),
    details: asRecord(payload.details),
  };
}

export async function buildApp(
  config: UsageServiceConfig = loadConfig(),
) {
  const app = Fastify({ logger: true });
  const repository = new UsageRepository(config.sqlitePath);
  const kafkaConfig = loadKafkaRuntimeConfig(config.serviceName);
  attachFastifyRequestMetrics(app, config.serviceName);
  const kafkaConsumer = new KafkaConsumerRunner({
    config: kafkaConfig,
    groupId: config.kafkaConsumerGroupId,
    topics: [NEUROFLOW_KAFKA_TOPICS.analyticsStream, NEUROFLOW_KAFKA_TOPICS.auditLog],
    handler: async (message) => {
      const envelope = asRecord(message.value);
      const payload = envelope.payload;

      if (message.topic === NEUROFLOW_KAFKA_TOPICS.analyticsStream) {
        const usageEvent = normalizeUsageEvent(payload);
        if (!usageEvent) {
          app.log.warn(
            {
              topic: message.topic,
              offset: message.offset,
            },
            "skipping invalid analytics event payload",
          );
          return;
        }
        repository.recordEvent(usageEvent);
        return;
      }

      if (message.topic === NEUROFLOW_KAFKA_TOPICS.auditLog) {
        const auditLogEvent = normalizeAuditLogEvent(payload);
        if (!auditLogEvent) {
          app.log.warn(
            {
              topic: message.topic,
              offset: message.offset,
            },
            "skipping invalid audit event payload",
          );
          return;
        }
        repository.recordAuditLog(auditLogEvent);
      }
    },
  });

  await app.register(cors, { origin: true });

  app.addHook("onRequest", async (request, reply) => {
    if (request.url.startsWith("/healthz")) {
      return;
    }
    if (!hasInternalToken(request.headers["x-internal-token"], config.internalToken)) {
      return reply.code(401).send({ message: "invalid internal token" });
    }
  });

  app.addHook("onReady", async () => {
    await kafkaConsumer.start(app.log);
  });

  app.addHook("onClose", async () => {
    await kafkaConsumer.stop(app.log);
  });

  app.get("/healthz", async () =>
    buildHealthPayload(config.serviceName, {
      eventStore: "sqlite",
      kafkaEnabled: kafkaConfig.enabled,
      kafkaBrokers: kafkaConfig.brokers,
      kafkaConsumerGroupId: config.kafkaConsumerGroupId,
    }),
  );

  app.post("/v1/internal/events", async (request, reply) => {
    const usageEvent = normalizeUsageEvent(request.body);
    if (!usageEvent) {
      return reply.code(400).send({ message: "invalid usage event payload" });
    }

    const event = repository.recordEvent(usageEvent);
    return reply.code(201).send(event);
  });

  app.get("/v1/organizations/:organizationId/usage/summary", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const query = request.query as { from?: string; to?: string };
    const periodEnd = query.to ?? new Date().toISOString();
    const periodStart =
      query.from ??
      new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    return reply.send(
      repository.summarizeOrganizationUsage({
        organizationId,
        periodStart,
        periodEnd,
      }),
    );
  });

  app.get("/v1/organizations/:organizationId/audit/logs", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const query = request.query as { from?: string; to?: string; limit?: string };
    const periodEnd = query.to ?? new Date().toISOString();
    const periodStart =
      query.from ??
      new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const limit = Number(query.limit ?? "100");

    return reply.send(
      repository.listAuditLogs({
        organizationId,
        periodStart,
        periodEnd,
        limit: Number.isFinite(limit) ? Math.min(500, Math.max(1, limit)) : 100,
      }),
    );
  });

  return app;
}
