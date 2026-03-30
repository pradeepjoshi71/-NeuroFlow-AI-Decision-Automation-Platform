import Fastify from "fastify";
import cors from "@fastify/cors";

import {
  MEMBERSHIP_ROLES,
  type AddMembershipRequest,
  type ApiKeyIntrospectionRequest,
  type ApiKeyIntrospectionResponse,
  type AuthorizeUserRequest,
  type AuthorizeUserResponse,
  type CreateApiKeyRequest,
  type CreateOrganizationRequest,
  type CreateTeamRequest,
  type GatewayPrincipal,
  type MembershipRole,
  type RevokeApiKeyResponse,
} from "@neuroflow/contracts";
import { attachFastifyRequestMetrics, buildHealthPayload } from "@neuroflow/observability";

import { loadConfig, type TenantServiceConfig } from "./config";
import { TenantRepository } from "./repository";

function requireInternalToken(
  providedToken: string | string[] | undefined,
  expectedToken: string,
): boolean {
  return typeof providedToken === "string" && providedToken === expectedToken;
}

function requireString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function isMembershipRole(value: unknown): value is MembershipRole {
  return typeof value === "string" && MEMBERSHIP_ROLES.includes(value as MembershipRole);
}

function assertUserHeader(userId: unknown): string | null {
  return typeof userId === "string" && userId.trim().length > 0 ? userId.trim() : null;
}

export async function buildApp(
  config: TenantServiceConfig = loadConfig(),
) {
  const app = Fastify({ logger: true });
  const repository = new TenantRepository(config.sqlitePath);

  attachFastifyRequestMetrics(app, config.serviceName);

  await app.register(cors, { origin: true });

  app.addHook("onRequest", async (request, reply) => {
    if (request.url.startsWith("/healthz")) {
      return;
    }
    if (!requireInternalToken(request.headers["x-internal-token"], config.internalToken)) {
      return reply.code(401).send({ message: "invalid internal token" });
    }
  });

  app.get("/healthz", async () =>
    buildHealthPayload(config.serviceName, {
      internalAuth: "x-internal-token",
    }),
  );

  app.post("/v1/organizations", async (request, reply) => {
    const body = (request.body ?? {}) as Partial<CreateOrganizationRequest>;
    const userId = assertUserHeader(request.headers["x-user-id"]);
    const name = requireString(body.name);
    if (!userId) {
      return reply.code(400).send({ message: "missing x-user-id header" });
    }
    if (!name) {
      return reply.code(400).send({ message: "organization name is required" });
    }
    const organization = repository.createOrganization({
      name,
      slug: requireString(body.slug) ?? undefined,
      createdBy: userId,
    });
    return reply.code(201).send(organization);
  });

  app.get("/v1/users/:userId/organizations", async (request, reply) => {
    const { userId } = request.params as { userId: string };
    return reply.send(repository.listOrganizationsForUser(userId));
  });

  app.get("/v1/organizations/:organizationId", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const organization = repository.getOrganization(organizationId);
    if (!organization) {
      return reply.code(404).send({ message: "organization not found" });
    }
    return reply.send(organization);
  });

  app.post("/v1/organizations/:organizationId/teams", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const body = (request.body ?? {}) as Partial<CreateTeamRequest>;
    const teamName = requireString(body.name);
    if (!teamName) {
      return reply.code(400).send({ message: "team name is required" });
    }
    const team = repository.createTeam({
      organizationId,
      name: teamName,
    });
    return reply.code(201).send(team);
  });

  app.get("/v1/organizations/:organizationId/teams", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    return reply.send(repository.listTeams(organizationId));
  });

  app.post("/v1/organizations/:organizationId/memberships", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const body = (request.body ?? {}) as Partial<AddMembershipRequest>;
    const userId = requireString(body.userId);
    if (!userId || !isMembershipRole(body.role)) {
      return reply.code(400).send({ message: "userId and valid role are required" });
    }
    const membership = repository.upsertMembership({
      organizationId,
      userId,
      role: body.role,
    });
    return reply.code(201).send(membership);
  });

  app.get("/v1/organizations/:organizationId/memberships", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    return reply.send(repository.listMemberships(organizationId));
  });

  app.post("/v1/organizations/:organizationId/api-keys", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    const body = (request.body ?? {}) as Partial<CreateApiKeyRequest>;
    const userId = assertUserHeader(request.headers["x-user-id"]);
    const name = requireString(body.name);
    if (!userId) {
      return reply.code(400).send({ message: "missing x-user-id header" });
    }
    if (!name) {
      return reply.code(400).send({ message: "api key name is required" });
    }
    const scopes = Array.isArray(body.scopes)
      ? body.scopes.filter((scope): scope is string => typeof scope === "string" && scope.length > 0)
      : ["rag:query", "documents:upload"];
    const issuedKey = repository.issueApiKey({
      organizationId,
      name,
      scopes,
      createdBy: userId,
    });
    return reply.code(201).send(issuedKey);
  });

  app.get("/v1/organizations/:organizationId/api-keys", async (request, reply) => {
    const { organizationId } = request.params as { organizationId: string };
    return reply.send(repository.listApiKeys(organizationId));
  });

  app.delete("/v1/organizations/:organizationId/api-keys/:apiKeyId", async (request, reply) => {
    const { organizationId, apiKeyId } = request.params as {
      organizationId: string;
      apiKeyId: string;
    };
    const revoked = repository.revokeApiKey(organizationId, apiKeyId);
    if (!revoked) {
      return reply.code(404).send({ message: "api key not found" });
    }
    const response: RevokeApiKeyResponse = {
      id: revoked.id,
      organizationId: revoked.organizationId,
      revokedAt: revoked.revokedAt ?? new Date().toISOString(),
    };
    return reply.send(response);
  });

  app.post("/v1/internal/authorize-user", async (request, reply) => {
    const body = (request.body ?? {}) as Partial<AuthorizeUserRequest>;
    const organizationId = requireString(body.organizationId);
    const userId = requireString(body.userId);
    if (!organizationId || !userId) {
      return reply.code(400).send({ message: "organizationId and userId are required" });
    }
    const membership = repository.findMembership(organizationId, userId);
    const requiredRoles = Array.isArray(body.requiredRoles)
      ? body.requiredRoles.filter(isMembershipRole)
      : [];
    const authorized = membership
      ? requiredRoles.length === 0 || requiredRoles.includes(membership.role)
      : false;
    const response: AuthorizeUserResponse = {
      authorized,
      organizationId,
      membership: membership ?? undefined,
    };
    return reply.send(response);
  });

  app.post("/v1/internal/introspect-api-key", async (request, reply) => {
    const body = (request.body ?? {}) as Partial<ApiKeyIntrospectionRequest>;
    const apiKey = requireString(body.apiKey);
    if (!apiKey) {
      return reply.code(400).send({ message: "apiKey is required" });
    }
    const record = repository.introspectApiKey(apiKey);
    if (!record) {
      const response: ApiKeyIntrospectionResponse = { active: false };
      return reply.send(response);
    }
    const principal: GatewayPrincipal = {
      principalType: "api_key",
      subject: record.id,
      organizationId: record.organizationId,
      apiKeyId: record.id,
      roles: ["service_account"],
      scopes: record.scopes,
    };
    const response: ApiKeyIntrospectionResponse = {
      active: true,
      principal,
    };
    return reply.send(response);
  });

  return app;
}
