import Fastify from "fastify";
import cors from "@fastify/cors";

import type {
  CreateWorkflowRequest,
  ManualWorkflowTriggerRequest,
  UpdateWorkflowRequest,
  WorkflowEventRequest,
} from "@neuroflow/contracts";
import { NEUROFLOW_KAFKA_TOPICS } from "@neuroflow/events";
import { KafkaConsumerRunner, loadKafkaRuntimeConfig } from "@neuroflow/messaging";
import { attachFastifyRequestMetrics, buildHealthPayload } from "@neuroflow/observability";

import { loadConfig, type WorkflowServiceConfig } from "./config";
import { WorkflowRepository } from "./repository";
import { WorkflowRuntime } from "./runtime";

function hasInternalToken(value: string | string[] | undefined, expected: string): boolean {
  return typeof value === "string" && value === expected;
}

function requireString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function requireUserHeader(value: string | string[] | undefined): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function normalizeWorkflowEvent(input: unknown): WorkflowEventRequest | null {
  const payload = asRecord(input);
  const organizationId = requireString(payload.organizationId);
  const eventName = requireString(payload.eventName);
  if (!organizationId || !eventName) {
    return null;
  }
  return {
    organizationId,
    eventName,
    source: requireString(payload.source) ?? "kafka",
    payload: asRecord(payload.payload),
  };
}

export async function buildApp(config: WorkflowServiceConfig = loadConfig()) {
  const app = Fastify({ logger: true });
  const repository = new WorkflowRepository(config.sqlitePath);
  const runtime = new WorkflowRuntime(repository, config);
  const kafkaConfig = loadKafkaRuntimeConfig(config.serviceName);
  attachFastifyRequestMetrics(app, config.serviceName);
  const kafkaConsumer = new KafkaConsumerRunner({
    config: kafkaConfig,
    groupId: config.kafkaConsumerGroupId,
    topics: [NEUROFLOW_KAFKA_TOPICS.workflowTriggers, NEUROFLOW_KAFKA_TOPICS.aiPipeline],
    handler: async (message) => {
      const envelope = asRecord(message.value);
      const workflowEvent = normalizeWorkflowEvent(envelope.payload);
      if (!workflowEvent) {
        app.log.warn(
          {
            topic: message.topic,
            offset: message.offset,
          },
          "skipping invalid workflow trigger payload",
        );
        return;
      }

      try {
        runtime.dispatchEvent(workflowEvent);
      } catch (error) {
        app.log.warn(
          {
            error,
            organizationId: workflowEvent.organizationId,
            eventName: workflowEvent.eventName,
            topic: message.topic,
            offset: message.offset,
          },
          "failed to dispatch workflow event from Kafka",
        );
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
    await runtime.startWorker(app.log);
    await kafkaConsumer.start(app.log);
  });

  app.addHook("onClose", async () => {
    await kafkaConsumer.stop(app.log);
    await runtime.stopWorker(app.log);
  });

  app.get("/healthz", async () =>
    buildHealthPayload(config.serviceName, {
      pollIntervalMs: config.pollIntervalMs,
      maxRunsPerPoll: config.maxRunsPerPoll,
      executionEngine: config.executionEngine,
      temporalTaskQueue: config.temporalTaskQueue,
      kafkaEnabled: kafkaConfig.enabled,
      kafkaBrokers: kafkaConfig.brokers,
      kafkaConsumerGroupId: config.kafkaConsumerGroupId,
    }),
  );

  app.get("/v1/organizations/:organizationId/workflows", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    return reply.send(runtime.listWorkflows(organizationId));
  });

  app.post("/v1/organizations/:organizationId/workflows", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const userId = requireUserHeader(request.headers["x-user-id"]);
    if (!userId) {
      return reply.code(400).send({ message: "missing x-user-id header" });
    }
    try {
      const workflow = runtime.createWorkflow(
        organizationId,
        userId,
        (request.body ?? {}) as CreateWorkflowRequest,
      );
      return reply.code(201).send(workflow);
    } catch (error) {
      return reply
        .code(400)
        .send({ message: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get("/v1/organizations/:organizationId/workflows/:workflowId", async (request, reply) => {
    const { organizationId, workflowId } = request.params as {
      organizationId: string;
      workflowId: string;
    };
    const workflow = runtime.getWorkflow(organizationId, workflowId);
    if (!workflow) {
      return reply.code(404).send({ message: "workflow not found" });
    }
    return reply.send(workflow);
  });

  app.patch("/v1/organizations/:organizationId/workflows/:workflowId", async (request, reply) => {
    const { organizationId, workflowId } = request.params as {
      organizationId: string;
      workflowId: string;
    };
    try {
      const workflow = runtime.updateWorkflow(
        organizationId,
        workflowId,
        (request.body ?? {}) as UpdateWorkflowRequest,
      );
      if (!workflow) {
        return reply.code(404).send({ message: "workflow not found" });
      }
      return reply.send(workflow);
    } catch (error) {
      return reply
        .code(400)
        .send({ message: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get(
    "/v1/organizations/:organizationId/workflows/:workflowId/runs",
    async (request, reply) => {
      const { organizationId, workflowId } = request.params as {
        organizationId: string;
        workflowId: string;
      };
      const workflow = runtime.getWorkflow(organizationId, workflowId);
      if (!workflow) {
        return reply.code(404).send({ message: "workflow not found" });
      }
      return reply.send(runtime.listRuns(organizationId, workflowId));
    },
  );

  app.post(
    "/v1/organizations/:organizationId/workflows/:workflowId/trigger",
    async (request, reply) => {
      const { organizationId, workflowId } = request.params as {
        organizationId: string;
        workflowId: string;
      };
      try {
        const run = runtime.triggerWorkflow(
          organizationId,
          workflowId,
          (request.body ?? {}) as ManualWorkflowTriggerRequest,
        );
        if (!run) {
          return reply.code(404).send({ message: "workflow not found" });
        }
        return reply.code(202).send(run);
      } catch (error) {
        return reply
          .code(400)
          .send({ message: error instanceof Error ? error.message : String(error) });
      }
    },
  );

  app.post("/v1/internal/events", async (request, reply) => {
    try {
      const response = runtime.dispatchEvent((request.body ?? {}) as WorkflowEventRequest);
      return reply.send(response);
    } catch (error) {
      return reply
        .code(400)
        .send({ message: error instanceof Error ? error.message : String(error) });
    }
  });

  return app;
}
