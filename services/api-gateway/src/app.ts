import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import multipart from "@fastify/multipart";

import type {
  AccessTokenIntrospectionResponse,
  ApiKeyIntrospectionResponse,
  AuthorizeUserResponse,
  CreateOrganizationRequest,
  GatewayPrincipal,
  MembershipRole,
  UsageEventRequest,
  WorkflowEventRequest,
} from "@neuroflow/contracts";
import {
  NEUROFLOW_EVENT_TYPES,
  NEUROFLOW_KAFKA_TOPICS,
  createEventEnvelope,
  type AiPipelineEventPayload,
  type AnalyticsUsageEventPayload,
  type AuditLogEventPayload,
  type WorkflowTriggerEventPayload,
} from "@neuroflow/events";
import { KafkaPublisher, loadKafkaRuntimeConfig } from "@neuroflow/messaging";
import {
  attachFastifyRequestMetrics,
  buildHealthPayload,
  recordAiLatency,
} from "@neuroflow/observability";

import { extractApiKey, extractBearerToken } from "./auth";
import { loadConfig, type GatewayConfig } from "./config";
import { fetchJson, isServiceError, jsonHeaders, ServiceError } from "./http";

function queryStringFromObject(values: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(values)) {
    if (typeof value === "string" && value.length > 0) {
      params.set(key, value);
    }
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export async function buildApp(
  config: GatewayConfig = loadConfig(),
) {
  const app = Fastify({ logger: true });
  const kafkaConfig = loadKafkaRuntimeConfig(config.serviceName);
  const kafkaPublisher = new KafkaPublisher(kafkaConfig);

  attachFastifyRequestMetrics(app, config.serviceName);

  await app.register(cors, { origin: config.corsOrigin === "*" ? true : config.corsOrigin });
  await app.register(multipart);

  app.setErrorHandler((error, request, reply) => {
    if (isServiceError(error)) {
      return reply.code(error.statusCode).send(error.body);
    }
    request.log.error({ error }, "unhandled gateway error");
    return reply.code(500).send({ message: "internal server error" });
  });

  app.get("/healthz", async () =>
    buildHealthPayload(config.serviceName, {
      identityServiceUrl: config.identityServiceUrl,
      tenantServiceUrl: config.tenantServiceUrl,
      usageServiceUrl: config.usageServiceUrl,
      workflowServiceUrl: config.workflowServiceUrl,
      ingestionServiceUrl: config.ingestionServiceUrl,
      ragServiceUrl: config.ragServiceUrl,
      kafkaEnabled: kafkaConfig.enabled,
      kafkaBrokers: kafkaConfig.brokers,
    }),
  );

  app.addHook("onReady", async () => {
    await kafkaPublisher.start(app.log);
  });

  app.addHook("onClose", async () => {
    await kafkaPublisher.stop(app.log);
  });

  app.post("/v1/auth/register", async (request, reply) => {
    const result = await fetchJson(`${config.identityServiceUrl}/v1/auth/register`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(request.body ?? {}),
    });
    return reply.code(201).send(result);
  });

  app.post("/v1/auth/login", async (request, reply) => {
    const result = await fetchJson(`${config.identityServiceUrl}/v1/auth/login`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(request.body ?? {}),
    });
    return reply.send(result);
  });

  app.get("/v1/auth/sso/login", async (request, reply) => {
    const query = request.query as Record<string, unknown>;
    const result = await fetchJson(
      `${config.identityServiceUrl}/v1/auth/sso/login${queryStringFromObject(query)}`,
    );
    return reply.send(result);
  });

  app.post("/v1/auth/oauth/token", async (request, reply) => {
    const result = await fetchJson(`${config.identityServiceUrl}/v1/auth/oauth/token`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(request.body ?? {}),
    });
    return reply.send(result);
  });

  app.get("/v1/auth/me", async (request, reply) => {
    const token = extractBearerToken(request.headers.authorization);
    if (!token) {
      throw new ServiceError(401, { message: "missing bearer token" });
    }
    const result = await fetchJson(`${config.identityServiceUrl}/v1/auth/me`, {
      headers: {
        authorization: `Bearer ${token}`,
      },
    });
    return reply.send(result);
  });

  app.get("/v1/organizations", async (request, reply) => {
    const principal = await requireUserPrincipal(request.headers.authorization);
    const userId = principal.userId ?? principal.subject;
    if (!userId) {
      throw new ServiceError(401, { message: "user principal missing subject" });
    }
    const result = await fetchJson(`${config.tenantServiceUrl}/v1/users/${userId}/organizations`, {
      headers: internalHeaders(config.internalToken),
    });
    return reply.send(result);
  });

  app.post("/v1/organizations", async (request, reply) => {
    const principal = await requireUserPrincipal(request.headers.authorization);
    const userId = principal.userId ?? principal.subject;
    if (!userId) {
      throw new ServiceError(401, { message: "user principal missing subject" });
    }
    const body = (request.body ?? {}) as Partial<CreateOrganizationRequest>;
    const result = await fetchJson(`${config.tenantServiceUrl}/v1/organizations`, {
      method: "POST",
      headers: internalHeaders(config.internalToken, {
        "x-user-id": userId,
        "content-type": "application/json",
      }),
      body: JSON.stringify(body),
    });
    void emitWorkflowEvent(app, config, kafkaPublisher, {
      organizationId: String((result as Record<string, unknown>).id),
      eventName: "organization.created",
      source: "api-gateway",
      payload: asRecord(result),
    }, request.id);
    void emitAuditLogEvent(app, kafkaPublisher, {
      organizationId: String((result as Record<string, unknown>).id),
      actorType: "user",
      actorId: principal.userId ?? principal.subject,
      action: "organization.create",
      outcome: "succeeded",
      resourceType: "organization",
      resourceId: String((result as Record<string, unknown>).id),
      details: asRecord(result),
    }, request.id);
    return reply.code(201).send(result);
  });

  app.get("/v1/organizations/:organizationId", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    await authorizeOrganizationAccess(request.headers, organizationId, []);
    const result = await fetchJson(`${config.tenantServiceUrl}/v1/organizations/${organizationId}`, {
      headers: internalHeaders(config.internalToken),
    });
    return reply.send(result);
  });

  app.post("/v1/organizations/:organizationId/teams", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const principal = await authorizeOrganizationAccess(request.headers, organizationId, [
      "owner",
      "admin",
    ]);
    const result = await fetchJson(`${config.tenantServiceUrl}/v1/organizations/${organizationId}/teams`, {
      method: "POST",
      headers: internalHeaders(config.internalToken, jsonHeaders()),
      body: JSON.stringify(request.body ?? {}),
    });
    void emitWorkflowEvent(app, config, kafkaPublisher, {
      organizationId,
      eventName: "team.created",
      source: "api-gateway",
      payload: asRecord(result),
    }, request.id);
    void emitAuditLogEvent(app, kafkaPublisher, {
      organizationId,
      actorType: principal.principalType === "user" ? "user" : "api_key",
      actorId: principal.userId ?? principal.apiKeyId ?? principal.subject,
      action: "team.create",
      outcome: "succeeded",
      resourceType: "team",
      resourceId: String((result as Record<string, unknown>).id ?? ""),
      details: asRecord(result),
    }, request.id);
    return reply.code(201).send(result);
  });

  app.get("/v1/organizations/:organizationId/teams", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    await authorizeOrganizationAccess(request.headers, organizationId, []);
    const result = await fetchJson(`${config.tenantServiceUrl}/v1/organizations/${organizationId}/teams`, {
      headers: internalHeaders(config.internalToken),
    });
    return reply.send(result);
  });

  app.post("/v1/organizations/:organizationId/memberships", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const principal = await authorizeOrganizationAccess(request.headers, organizationId, [
      "owner",
      "admin",
    ]);
    const result = await fetchJson(
      `${config.tenantServiceUrl}/v1/organizations/${organizationId}/memberships`,
      {
        method: "POST",
        headers: internalHeaders(config.internalToken, jsonHeaders()),
        body: JSON.stringify(request.body ?? {}),
      },
    );
    void emitWorkflowEvent(app, config, kafkaPublisher, {
      organizationId,
      eventName: "membership.upserted",
      source: "api-gateway",
      payload: asRecord(result),
    }, request.id);
    void emitAuditLogEvent(app, kafkaPublisher, {
      organizationId,
      actorType: principal.principalType === "user" ? "user" : "api_key",
      actorId: principal.userId ?? principal.apiKeyId ?? principal.subject,
      action: "membership.upsert",
      outcome: "succeeded",
      resourceType: "membership",
      resourceId: String((result as Record<string, unknown>).id ?? ""),
      details: asRecord(result),
    }, request.id);
    return reply.code(201).send(result);
  });

  app.get("/v1/organizations/:organizationId/memberships", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    await authorizeOrganizationAccess(request.headers, organizationId, ["owner", "admin"]);
    const result = await fetchJson(
      `${config.tenantServiceUrl}/v1/organizations/${organizationId}/memberships`,
      {
        headers: internalHeaders(config.internalToken),
      },
    );
    return reply.send(result);
  });

  app.post("/v1/organizations/:organizationId/api-keys", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const principal = await authorizeOrganizationAccess(request.headers, organizationId, [
      "owner",
      "admin",
    ]);
    if (!principal.userId) {
      throw new ServiceError(403, { message: "api keys cannot create other api keys" });
    }
    const result = await fetchJson(
      `${config.tenantServiceUrl}/v1/organizations/${organizationId}/api-keys`,
      {
        method: "POST",
        headers: internalHeaders(config.internalToken, {
          "x-user-id": principal.userId,
          "content-type": "application/json",
        }),
        body: JSON.stringify(request.body ?? {}),
      },
    );
    void emitWorkflowEvent(app, config, kafkaPublisher, {
      organizationId,
      eventName: "api_key.created",
      source: "api-gateway",
      payload: asRecord(result),
    }, request.id);
    void emitAuditLogEvent(app, kafkaPublisher, {
      organizationId,
      actorType: "user",
      actorId: principal.userId ?? principal.subject,
      action: "api_key.create",
      outcome: "succeeded",
      resourceType: "api_key",
      resourceId: String((result as Record<string, unknown>).id ?? ""),
      details: asRecord(result),
    }, request.id);
    return reply.code(201).send(result);
  });

  app.get("/v1/organizations/:organizationId/api-keys", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const principal = await authorizeOrganizationAccess(request.headers, organizationId, [
      "owner",
      "admin",
    ]);
    if (!principal.userId) {
      throw new ServiceError(403, { message: "api keys cannot list api keys" });
    }
    const result = await fetchJson(
      `${config.tenantServiceUrl}/v1/organizations/${organizationId}/api-keys`,
      {
        headers: internalHeaders(config.internalToken),
      },
    );
    return reply.send(result);
  });

  app.delete(
    "/v1/organizations/:organizationId/api-keys/:apiKeyId",
    async (request, reply) => {
      const { organizationId, apiKeyId } = request.params as {
        organizationId: string;
        apiKeyId: string;
      };
      const principal = await authorizeOrganizationAccess(request.headers, organizationId, [
        "owner",
        "admin",
      ]);
      if (!principal.userId) {
        throw new ServiceError(403, { message: "api keys cannot revoke api keys" });
      }

      const result = await fetchJson(
        `${config.tenantServiceUrl}/v1/organizations/${organizationId}/api-keys/${apiKeyId}`,
        {
          method: "DELETE",
          headers: internalHeaders(config.internalToken),
        },
      );
      void emitWorkflowEvent(app, config, kafkaPublisher, {
        organizationId,
        eventName: "api_key.revoked",
        source: "api-gateway",
        payload: asRecord(result),
      }, request.id);
      void emitAuditLogEvent(app, kafkaPublisher, {
        organizationId,
        actorType: "user",
        actorId: principal.userId ?? principal.subject,
        action: "api_key.revoke",
        outcome: "succeeded",
        resourceType: "api_key",
        resourceId: apiKeyId,
        details: asRecord(result),
      }, request.id);
      return reply.send(result);
    },
  );

  app.get("/v1/organizations/:organizationId/usage/summary", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const principal = await authorizeOrganizationAccess(request.headers, organizationId, [
      "owner",
      "admin",
    ]);
    if (!principal.userId) {
      throw new ServiceError(403, { message: "api keys cannot access usage summaries" });
    }
    const query = request.query as Record<string, unknown>;
    const result = await fetchJson(
      `${config.usageServiceUrl}/v1/organizations/${organizationId}/usage/summary${queryStringFromObject(query)}`,
      {
        headers: internalHeaders(config.internalToken),
      },
    );
    return reply.send(result);
  });

  app.get("/v1/organizations/:organizationId/workflows", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    await authorizeOrganizationAccess(request.headers, organizationId, []);
    const result = await fetchJson(
      `${config.workflowServiceUrl}/v1/organizations/${organizationId}/workflows`,
      {
        headers: internalHeaders(config.internalToken),
      },
    );
    return reply.send(result);
  });

  app.post("/v1/organizations/:organizationId/workflows", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const principal = await authorizeOrganizationAccess(request.headers, organizationId, [
      "owner",
      "admin",
    ]);
    if (!principal.userId) {
      throw new ServiceError(403, { message: "api keys cannot create workflows" });
    }
    const result = await fetchJson(
      `${config.workflowServiceUrl}/v1/organizations/${organizationId}/workflows`,
      {
        method: "POST",
        headers: internalHeaders(config.internalToken, {
          "x-user-id": principal.userId,
          "content-type": "application/json",
        }),
        body: JSON.stringify(request.body ?? {}),
      },
    );
    void emitAuditLogEvent(app, kafkaPublisher, {
      organizationId,
      actorType: "user",
      actorId: principal.userId ?? principal.subject,
      action: "workflow.create",
      outcome: "succeeded",
      resourceType: "workflow",
      resourceId: String((result as Record<string, unknown>).id ?? ""),
      details: asRecord(result),
    }, request.id);
    return reply.code(201).send(result);
  });

  app.get("/v1/organizations/:organizationId/workflows/:workflowId", async (request, reply) => {
    const { organizationId, workflowId } = request.params as {
      organizationId: string;
      workflowId: string;
    };
    await authorizeOrganizationAccess(request.headers, organizationId, []);
    const result = await fetchJson(
      `${config.workflowServiceUrl}/v1/organizations/${organizationId}/workflows/${workflowId}`,
      {
        headers: internalHeaders(config.internalToken),
      },
    );
    return reply.send(result);
  });

  app.patch(
    "/v1/organizations/:organizationId/workflows/:workflowId",
    async (request, reply) => {
      const { organizationId, workflowId } = request.params as {
        organizationId: string;
        workflowId: string;
      };
      const principal = await authorizeOrganizationAccess(request.headers, organizationId, [
        "owner",
        "admin",
      ]);
      if (!principal.userId) {
        throw new ServiceError(403, { message: "api keys cannot update workflows" });
      }
      const result = await fetchJson(
        `${config.workflowServiceUrl}/v1/organizations/${organizationId}/workflows/${workflowId}`,
        {
          method: "PATCH",
          headers: internalHeaders(config.internalToken, jsonHeaders()),
          body: JSON.stringify(request.body ?? {}),
        },
      );
      void emitAuditLogEvent(app, kafkaPublisher, {
        organizationId,
        actorType: "user",
        actorId: principal.userId ?? principal.subject,
        action: "workflow.update",
        outcome: "succeeded",
        resourceType: "workflow",
        resourceId: workflowId,
        details: asRecord(result),
      }, request.id);
      return reply.send(result);
    },
  );

  app.get(
    "/v1/organizations/:organizationId/workflows/:workflowId/runs",
    async (request, reply) => {
      const { organizationId, workflowId } = request.params as {
        organizationId: string;
        workflowId: string;
      };
      await authorizeOrganizationAccess(request.headers, organizationId, ["owner", "admin"]);
      const result = await fetchJson(
        `${config.workflowServiceUrl}/v1/organizations/${organizationId}/workflows/${workflowId}/runs`,
        {
          headers: internalHeaders(config.internalToken),
        },
      );
      return reply.send(result);
    },
  );

  app.post(
    "/v1/organizations/:organizationId/workflows/:workflowId/trigger",
    async (request, reply) => {
      const { organizationId, workflowId } = request.params as {
        organizationId: string;
        workflowId: string;
      };
      const principal = await authorizeOrganizationAccess(request.headers, organizationId, [
        "owner",
        "admin",
      ]);
      const result = await fetchJson(
        `${config.workflowServiceUrl}/v1/organizations/${organizationId}/workflows/${workflowId}/trigger`,
        {
          method: "POST",
          headers: internalHeaders(config.internalToken, jsonHeaders()),
          body: JSON.stringify(request.body ?? {}),
        },
      );
      void emitAuditLogEvent(app, kafkaPublisher, {
        organizationId,
        actorType: principal.principalType === "user" ? "user" : "api_key",
        actorId: principal.userId ?? principal.apiKeyId ?? principal.subject,
        action: "workflow.trigger.manual",
        outcome: "succeeded",
        resourceType: "workflow",
        resourceId: workflowId,
        details: asRecord(result),
      }, request.id);
      void emitUsageEvent(
        app,
        config,
        kafkaPublisher,
        principal,
        {
          organizationId,
          actorType: principal.principalType === "user" ? "user" : "api_key",
          actorId: principal.userId ?? principal.apiKeyId ?? principal.subject,
          service: "workflow-service",
          operation: "workflow.trigger.manual",
          units: 1,
          metadata: {
            workflowId,
            runId: String((result as Record<string, unknown>).id ?? ""),
          },
        },
        request.id,
      );
      return reply.code(202).send(result);
    },
  );

  app.post("/v1/organizations/:organizationId/documents/upload", async (request, reply) => {
    const startedAt = process.hrtime.bigint();
    const { organizationId } = request.params as { organizationId: string };
    const principal = await authorizeOrganizationAccess(request.headers, organizationId, []);
    const part = await request.file();
    if (!part) {
      throw new ServiceError(400, { message: "multipart file field is required" });
    }

    const fileBuffer = await part.toBuffer();
    const form = new FormData();
    form.append(
      "file",
      new File([new Uint8Array(fileBuffer)], part.filename, { type: part.mimetype }),
    );

    const result = await fetchJson(
      `${config.ingestionServiceUrl}/v1/tenants/${organizationId}/documents/upload`,
      {
        method: "POST",
        body: form,
      },
    );
    const uploadPayload = {
      ...asRecord(result),
      fileName: part.filename,
      mimeType: part.mimetype,
    };
    void emitAiPipelineEvent(app, kafkaPublisher, {
      organizationId,
      eventName: "document.upload.accepted",
      source: "api-gateway",
      payload: uploadPayload,
      stage: "upload",
    }, request.id);
    void emitWorkflowEvent(app, config, kafkaPublisher, {
      organizationId,
      eventName: "document.upload.accepted",
      source: "api-gateway",
      payload: uploadPayload,
    }, request.id);

    void emitUsageEvent(app, config, kafkaPublisher, principal, {
      organizationId,
      actorType: principal.principalType === "user" ? "user" : "api_key",
      actorId: principal.userId ?? principal.apiKeyId ?? principal.subject,
      service: "ingestion-service",
      operation: "documents.upload",
      units: fileBuffer.byteLength,
      metadata: {
        fileName: part.filename,
        mimeType: part.mimetype,
      },
    }, request.id);
    void emitAuditLogEvent(app, kafkaPublisher, {
      organizationId,
      actorType: principal.principalType === "user" ? "user" : "api_key",
      actorId: principal.userId ?? principal.apiKeyId ?? principal.subject,
      action: "document.upload",
      outcome: "succeeded",
      resourceType: "document",
      resourceId: String((result as Record<string, unknown>).document_id ?? ""),
      details: {
        fileName: part.filename,
        mimeType: part.mimetype,
      },
    }, request.id);

    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    recordAiLatency(config.serviceName, "ingestion.upload.end_to_end", durationMs, {
      "ai.stage": "ingestion",
      "http.route": "/v1/organizations/:organizationId/documents/upload",
      "http.response.status_code": 202,
    });

    return reply.code(202).send(result);
  });

  app.get("/v1/organizations/:organizationId/documents/:documentId", async (request, reply) => {
    const { organizationId, documentId } = request.params as {
      organizationId: string;
      documentId: string;
    };
    await authorizeOrganizationAccess(request.headers, organizationId, []);
    const result = await fetchJson(
      `${config.ingestionServiceUrl}/v1/tenants/${organizationId}/documents/${documentId}`,
    );
    return reply.send(result);
  });

  app.post("/v1/organizations/:organizationId/query", async (request, reply) => {
    const startedAt = process.hrtime.bigint();
    const { organizationId } = request.params as { organizationId: string };
    const principal = await authorizeOrganizationAccess(request.headers, organizationId, []);
    const requestBody =
      typeof request.body === "object" && request.body !== null
        ? (request.body as Record<string, unknown>)
        : {};
    const result = await fetchJson(`${config.ragServiceUrl}/v1/tenants/${organizationId}/query`, {
      method: "POST",
      headers: jsonHeaders(),
      body: JSON.stringify(requestBody),
    });
    const queryPayload = {
      request: requestBody,
      response: asRecord(result),
    };
    void emitAiPipelineEvent(app, kafkaPublisher, {
      organizationId,
      eventName: "rag.query.completed",
      source: "api-gateway",
      payload: queryPayload,
      stage: "query",
    }, request.id);
    void emitWorkflowEvent(app, config, kafkaPublisher, {
      organizationId,
      eventName: "rag.query.completed",
      source: "api-gateway",
      payload: queryPayload,
    }, request.id);

    void emitUsageEvent(app, config, kafkaPublisher, principal, {
      organizationId,
      actorType: principal.principalType === "user" ? "user" : "api_key",
      actorId: principal.userId ?? principal.apiKeyId ?? principal.subject,
      service: "rag-service",
      operation: "query.execute",
      units: 1,
      metadata: typeof result === "object" && result ? (result as Record<string, unknown>) : {},
    }, request.id);
    void emitAuditLogEvent(app, kafkaPublisher, {
      organizationId,
      actorType: principal.principalType === "user" ? "user" : "api_key",
      actorId: principal.userId ?? principal.apiKeyId ?? principal.subject,
      action: "rag.query.execute",
      outcome: "succeeded",
      resourceType: "query",
      resourceId: null,
      details: {
        question:
          typeof requestBody.question === "string" ? requestBody.question : "",
        topK: typeof requestBody.top_k === "number" ? requestBody.top_k : null,
      },
    }, request.id);

    const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
    const resultPayload = asRecord(result);
    recordAiLatency(config.serviceName, "rag.query.end_to_end", durationMs, {
      "ai.stage": "rag",
      "ai.model":
        typeof resultPayload.model === "string" ? resultPayload.model : "unknown",
      "http.route": "/v1/organizations/:organizationId/query",
      "http.response.status_code": 200,
    });

    return reply.send(result);
  });

  return app;

  async function requireUserPrincipal(
    authorizationHeader: string | string[] | undefined,
  ): Promise<GatewayPrincipal> {
    const token = extractBearerToken(authorizationHeader);
    if (!token) {
      throw new ServiceError(401, { message: "missing bearer token" });
    }
    if (token.startsWith("nf_")) {
      throw new ServiceError(403, { message: "api keys cannot access this endpoint" });
    }
    try {
      const introspection = await fetchJson<AccessTokenIntrospectionResponse>(
        `${config.identityServiceUrl}/v1/internal/introspect-access-token`,
        {
          method: "POST",
          headers: internalHeaders(config.internalToken, jsonHeaders()),
          body: JSON.stringify({ token }),
        },
      );
      if (
        !introspection.active ||
        !introspection.principal ||
        introspection.principal.principalType !== "user"
      ) {
        throw new ServiceError(401, { message: "invalid or expired bearer token" });
      }
      return introspection.principal;
    } catch (error) {
      if (isServiceError(error) && error.statusCode >= 500) {
        throw new ServiceError(502, { message: "identity service unavailable" });
      }
      throw new ServiceError(401, { message: "invalid or expired bearer token" });
    }
  }

  async function authorizeOrganizationAccess(
    headers: {
      authorization?: string | string[];
      "x-api-key"?: string | string[];
    },
    organizationId: string,
    requiredRoles: MembershipRole[],
  ): Promise<GatewayPrincipal> {
    const apiKey = extractApiKey(headers);
    if (apiKey) {
      if (requiredRoles.length > 0) {
        throw new ServiceError(403, { message: "api keys cannot access this admin operation" });
      }
      const introspection = await fetchJson<ApiKeyIntrospectionResponse>(
        `${config.tenantServiceUrl}/v1/internal/introspect-api-key`,
        {
          method: "POST",
          headers: internalHeaders(config.internalToken, jsonHeaders()),
          body: JSON.stringify({ apiKey }),
        },
      );
      if (!introspection.active || !introspection.principal) {
        throw new ServiceError(401, { message: "invalid api key" });
      }
      if (introspection.principal.organizationId !== organizationId) {
        throw new ServiceError(403, { message: "api key is not valid for this organization" });
      }
      return introspection.principal;
    }

    const principal = await requireUserPrincipal(headers.authorization);
    const userId = principal.userId ?? principal.subject;
    if (!userId) {
      throw new ServiceError(401, { message: "user principal missing subject" });
    }
    if (principal.organizationId && principal.organizationId !== organizationId) {
      throw new ServiceError(403, { message: "token is not valid for this organization" });
    }
    const authorization = await fetchJson<AuthorizeUserResponse>(
      `${config.tenantServiceUrl}/v1/internal/authorize-user`,
      {
        method: "POST",
        headers: internalHeaders(config.internalToken, jsonHeaders()),
        body: JSON.stringify({
          organizationId,
          userId,
          requiredRoles,
        }),
      },
    );
    if (!authorization.authorized || !authorization.membership) {
      throw new ServiceError(403, { message: "user is not authorized for this organization" });
    }
    return {
      ...principal,
      organizationId,
      roles: [authorization.membership.role],
    };
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function internalHeaders(
  internalToken: string,
  extraHeaders: Record<string, string> = {},
): Record<string, string> {
  return {
    "x-internal-token": internalToken,
    ...extraHeaders,
  };
}

async function emitUsageEvent(
  app: FastifyInstance,
  config: GatewayConfig,
  kafkaPublisher: KafkaPublisher,
  principal: GatewayPrincipal,
  event: UsageEventRequest,
  traceId: string | null,
): Promise<void> {
  try {
    if (kafkaPublisher.isEnabled()) {
      const envelope = createEventEnvelope<AnalyticsUsageEventPayload>({
        eventType: NEUROFLOW_EVENT_TYPES.analyticsUsageRecorded,
        producer: config.serviceName,
        organizationId: event.organizationId,
        traceId,
        payload: {
          ...event,
          source: config.serviceName,
          traceId: traceId ?? undefined,
        },
      });
      await kafkaPublisher.publish({
        topic: NEUROFLOW_KAFKA_TOPICS.analyticsStream,
        key: event.organizationId,
        value: envelope,
      });
      return;
    }
    await fetchJson(`${config.usageServiceUrl}/v1/internal/events`, {
      method: "POST",
      headers: internalHeaders(config.internalToken, jsonHeaders()),
      body: JSON.stringify(event),
    });
  } catch (error) {
    app.log.warn(
      {
        error,
        principalType: principal.principalType,
        organizationId: event.organizationId,
        operation: event.operation,
      },
      "failed to emit usage event",
    );
  }
}

async function emitWorkflowEvent(
  app: FastifyInstance,
  config: GatewayConfig,
  kafkaPublisher: KafkaPublisher,
  event: WorkflowEventRequest,
  traceId: string | null,
): Promise<void> {
  try {
    if (kafkaPublisher.isEnabled()) {
      const envelope = createEventEnvelope<WorkflowTriggerEventPayload>({
        eventType: NEUROFLOW_EVENT_TYPES.workflowTriggerEvent,
        producer: config.serviceName,
        organizationId: event.organizationId,
        traceId,
        payload: event,
      });
      await kafkaPublisher.publish({
        topic: NEUROFLOW_KAFKA_TOPICS.workflowTriggers,
        key: event.organizationId,
        value: envelope,
      });
      return;
    }
    await fetchJson(`${config.workflowServiceUrl}/v1/internal/events`, {
      method: "POST",
      headers: internalHeaders(config.internalToken, jsonHeaders()),
      body: JSON.stringify(event),
    });
  } catch (error) {
    app.log.warn(
      {
        error,
        organizationId: event.organizationId,
        eventName: event.eventName,
      },
      "failed to emit workflow event",
    );
  }
}

async function emitAiPipelineEvent(
  app: FastifyInstance,
  kafkaPublisher: KafkaPublisher,
  event: AiPipelineEventPayload,
  traceId: string | null,
): Promise<void> {
  if (!kafkaPublisher.isEnabled()) {
    return;
  }
  try {
    const envelope = createEventEnvelope<AiPipelineEventPayload>({
      eventType: NEUROFLOW_EVENT_TYPES.aiPipelineEvent,
      producer: "neuroflow-api-gateway",
      organizationId: event.organizationId,
      traceId,
      payload: event,
    });
    await kafkaPublisher.publish({
      topic: NEUROFLOW_KAFKA_TOPICS.aiPipeline,
      key: event.organizationId,
      value: envelope,
    });
  } catch (error) {
    app.log.warn(
      {
        error,
        organizationId: event.organizationId,
        eventName: event.eventName,
      },
      "failed to emit AI pipeline event",
    );
  }
}

async function emitAuditLogEvent(
  app: FastifyInstance,
  kafkaPublisher: KafkaPublisher,
  event: AuditLogEventPayload,
  traceId: string | null,
): Promise<void> {
  if (!kafkaPublisher.isEnabled()) {
    return;
  }
  try {
    const envelope = createEventEnvelope<AuditLogEventPayload>({
      eventType: NEUROFLOW_EVENT_TYPES.auditLogRecorded,
      producer: "neuroflow-api-gateway",
      organizationId: event.organizationId,
      traceId,
      payload: event,
    });
    await kafkaPublisher.publish({
      topic: NEUROFLOW_KAFKA_TOPICS.auditLog,
      key: event.organizationId ?? "system",
      value: envelope,
    });
  } catch (error) {
    app.log.warn(
      {
        error,
        organizationId: event.organizationId,
        action: event.action,
      },
      "failed to emit audit log event",
    );
  }
}
