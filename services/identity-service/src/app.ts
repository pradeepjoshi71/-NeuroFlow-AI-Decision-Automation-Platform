import Fastify from "fastify";
import cors from "@fastify/cors";

import type {
  AccessTokenIntrospectionRequest,
  AccessTokenIntrospectionResponse,
  AuthTokenResponse,
  GatewayPrincipal,
  LoginRequest,
  OAuth2TokenRequest,
  RegisterUserRequest,
} from "@neuroflow/contracts";
import { attachFastifyRequestMetrics, buildHealthPayload } from "@neuroflow/observability";

import { loadConfig, type IdentityServiceConfig } from "./config";
import {
  buildSsoLoginResponse,
  exchangeOAuth2Token,
  fetchKeycloakUserInfo,
  verifyKeycloakAccessToken,
} from "./keycloak";
import { IdentityRepository } from "./repository";
import { hashPassword, signAccessToken, verifyAccessToken, verifyPassword } from "./security";

function requireString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function hasInternalToken(value: string | string[] | undefined, expected: string): boolean {
  return typeof value === "string" && value === expected;
}

function getBearerToken(headerValue: string | string[] | undefined): string | null {
  const normalizedHeader = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!normalizedHeader?.startsWith("Bearer ")) {
    return null;
  }
  return normalizedHeader.slice("Bearer ".length).trim();
}

export async function buildApp(
  config: IdentityServiceConfig = loadConfig(),
) {
  const app = Fastify({ logger: true });
  const repository = new IdentityRepository(config.sqlitePath);

  attachFastifyRequestMetrics(app, config.serviceName);

  await app.register(cors, { origin: true });

  app.addHook("onRequest", async (request, reply) => {
    if (!request.url.startsWith("/v1/internal/")) {
      return;
    }
    if (!hasInternalToken(request.headers["x-internal-token"], config.internalToken)) {
      return reply.code(401).send({ message: "invalid internal token" });
    }
  });

  app.get("/healthz", async () =>
    buildHealthPayload(config.serviceName, {
      authProvider: config.authProvider,
      jwtTtlSeconds: config.jwtTtlSeconds,
      keycloakIssuer: config.authProvider === "keycloak" ? config.keycloakIssuer : null,
    }),
  );

  app.post("/v1/auth/register", async (request, reply) => {
    if (config.authProvider === "keycloak") {
      return reply
        .code(400)
        .send({ message: "registration is managed by Keycloak for this environment" });
    }

    const body = (request.body ?? {}) as Partial<RegisterUserRequest>;
    const email = requireString(body.email);
    const password = requireString(body.password);
    const fullName = requireString(body.fullName);

    if (!email || !password || !fullName) {
      return reply.code(400).send({ message: "email, password, and fullName are required" });
    }
    if (password.length < 8) {
      return reply.code(400).send({ message: "password must be at least 8 characters" });
    }
    if (repository.findUserByEmail(email)) {
      return reply.code(409).send({ message: "user already exists for that email" });
    }

    const user = repository.createUser({
      email,
      fullName,
      passwordHash: hashPassword(password),
    });
    const accessToken = await signAccessToken({
      jwtSecret: config.jwtSecret,
      user,
      ttlSeconds: config.jwtTtlSeconds,
    });
    const response: AuthTokenResponse = {
      accessToken,
      expiresInSeconds: config.jwtTtlSeconds,
      user,
    };
    return reply.code(201).send(response);
  });

  app.post("/v1/auth/login", async (request, reply) => {
    const body = (request.body ?? {}) as Partial<LoginRequest>;
    const email = requireString(body.email);
    const password = requireString(body.password);
    if (!email || !password) {
      return reply.code(400).send({ message: "email and password are required" });
    }

    if (config.authProvider === "keycloak") {
      try {
        const tokenResponse = await exchangeOAuth2Token(config, {
          grantType: "password",
          username: email,
          password,
        });
        const claims = await verifyKeycloakAccessToken(config, tokenResponse.accessToken);
        const user = {
          id: claims.subject,
          email: claims.email ?? email,
          fullName: claims.fullName ?? email,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        };
        const response: AuthTokenResponse = {
          accessToken: tokenResponse.accessToken,
          expiresInSeconds: tokenResponse.expiresInSeconds,
          user,
        };
        return reply.send(response);
      } catch (error) {
        request.log.warn({ error }, "keycloak password login failed");
        return reply.code(401).send({ message: "invalid credentials" });
      }
    }

    const user = repository.findUserByEmail(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return reply.code(401).send({ message: "invalid email or password" });
    }

    const accessToken = await signAccessToken({
      jwtSecret: config.jwtSecret,
      user,
      ttlSeconds: config.jwtTtlSeconds,
    });
    const response: AuthTokenResponse = {
      accessToken,
      expiresInSeconds: config.jwtTtlSeconds,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      },
    };
    return reply.send(response);
  });

  app.get("/v1/auth/sso/login", async (request, reply) => {
    if (config.authProvider !== "keycloak") {
      return reply.code(400).send({ message: "SSO is not enabled" });
    }
    const query = request.query as {
      redirect_uri?: string;
      state?: string;
      scope?: string;
      organization_id?: string;
      idp_hint?: string;
      prompt?: string;
    };

    const redirectUri = requireString(query.redirect_uri);
    if (!redirectUri) {
      return reply.code(400).send({ message: "redirect_uri is required" });
    }

    return reply.send(
      buildSsoLoginResponse(config, {
        redirectUri,
        state: requireString(query.state) ?? undefined,
        scope: requireString(query.scope) ?? undefined,
        organizationId: requireString(query.organization_id) ?? undefined,
        idpHint: requireString(query.idp_hint) ?? undefined,
        prompt: requireString(query.prompt) ?? undefined,
      }),
    );
  });

  app.post("/v1/auth/oauth/token", async (request, reply) => {
    if (config.authProvider !== "keycloak") {
      return reply.code(400).send({ message: "OAuth2 token endpoint is not enabled" });
    }

    try {
      const tokenResponse = await exchangeOAuth2Token(
        config,
        (request.body ?? {}) as OAuth2TokenRequest,
      );
      return reply.send(tokenResponse);
    } catch (error) {
      return reply
        .code(400)
        .send({ message: error instanceof Error ? error.message : String(error) });
    }
  });

  app.get("/v1/auth/me", async (request, reply) => {
    const token = getBearerToken(request.headers.authorization);
    if (!token) {
      return reply.code(401).send({ message: "missing bearer token" });
    }

    if (config.authProvider === "keycloak") {
      try {
        const claims = await verifyKeycloakAccessToken(config, token);
        const userInfo =
          claims.email && claims.fullName
            ? {
                subject: claims.subject,
                email: claims.email,
                fullName: claims.fullName,
              }
            : await fetchKeycloakUserInfo(config, token);
        const now = new Date().toISOString();
        return reply.send({
          id: userInfo.subject,
          email: userInfo.email ?? `${userInfo.subject}@keycloak.local`,
          fullName: userInfo.fullName ?? userInfo.email ?? userInfo.subject,
          createdAt: now,
          updatedAt: now,
        });
      } catch (error) {
        request.log.warn({ error }, "keycloak token verification failed");
        return reply.code(401).send({ message: "invalid or expired token" });
      }
    }

    try {
      const payload = await verifyAccessToken(config.jwtSecret, token);
      const user = repository.findUserById(payload.subject);
      if (!user) {
        return reply.code(404).send({ message: "user not found" });
      }
      return reply.send({
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt,
      });
    } catch (error) {
      request.log.warn({ error }, "token verification failed");
      return reply.code(401).send({ message: "invalid or expired token" });
    }
  });

  app.post("/v1/internal/introspect-access-token", async (request, reply) => {
    const body = (request.body ?? {}) as Partial<AccessTokenIntrospectionRequest>;
    const token = requireString(body.token);
    if (!token) {
      return reply.code(400).send({ message: "token is required" });
    }

    let principal: GatewayPrincipal | null = null;
    try {
      if (config.authProvider === "keycloak") {
        const claims = await verifyKeycloakAccessToken(config, token);
        const userInfo =
          claims.email && claims.fullName
            ? {
                subject: claims.subject,
                email: claims.email,
                fullName: claims.fullName,
              }
            : await fetchKeycloakUserInfo(config, token);
        principal = {
          principalType: "user",
          subject: claims.subject,
          userId: claims.subject,
          organizationId: claims.organizationId,
          email: userInfo.email ?? undefined,
          roles: [],
          scopes: claims.scopes,
        };
      } else {
        const payload = await verifyAccessToken(config.jwtSecret, token);
        principal = {
          principalType: "user",
          subject: payload.subject,
          userId: payload.subject,
          email: payload.email,
          roles: [],
          scopes: [],
        };
      }
    } catch {
      const response: AccessTokenIntrospectionResponse = { active: false };
      return reply.send(response);
    }

    const response: AccessTokenIntrospectionResponse = {
      active: true,
      principal: principal ?? undefined,
    };
    return reply.send(response);
  });

  return app;
}
