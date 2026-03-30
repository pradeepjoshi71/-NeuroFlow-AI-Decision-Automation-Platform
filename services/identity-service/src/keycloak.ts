import { createRemoteJWKSet, jwtVerify } from "jose";

import type {
  OAuth2TokenRequest,
  OAuth2TokenResponse,
  SsoLoginResponse,
} from "@neuroflow/contracts";

import type { IdentityServiceConfig } from "./config";

const jwksCache = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function getJwks(config: IdentityServiceConfig): ReturnType<typeof createRemoteJWKSet> {
  const cached = jwksCache.get(config.keycloakJwksUrl);
  if (cached) {
    return cached;
  }
  const jwks = createRemoteJWKSet(new URL(config.keycloakJwksUrl));
  jwksCache.set(config.keycloakJwksUrl, jwks);
  return jwks;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function requireString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function parseScope(value: unknown): string[] {
  if (typeof value !== "string") {
    return [];
  }
  return value
    .split(" ")
    .map((scope) => scope.trim())
    .filter((scope) => scope.length > 0);
}

function extractOrganizationId(payload: Record<string, unknown>): string | undefined {
  const directClaims = [
    requireString(payload.organization_id),
    requireString(payload.tenant_id),
    requireString(payload.org_id),
  ];
  const foundDirect = directClaims.find((value) => Boolean(value));
  if (foundDirect) {
    return foundDirect;
  }

  const orgClaim = asRecord(payload.organization);
  return requireString(orgClaim.id) ?? undefined;
}

function appendClientCredentials(params: URLSearchParams, config: IdentityServiceConfig): void {
  params.set("client_id", config.keycloakClientId);
  if (config.keycloakClientSecret) {
    params.set("client_secret", config.keycloakClientSecret);
  }
}

async function postToken(
  config: IdentityServiceConfig,
  params: URLSearchParams,
): Promise<Record<string, unknown>> {
  const response = await fetch(config.keycloakTokenEndpoint, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });
  const rawText = await response.text();
  const parsed = rawText
    ? (() => {
        try {
          return asRecord(JSON.parse(rawText));
        } catch {
          return { message: rawText };
        }
      })()
    : {};
  if (!response.ok) {
    const description =
      requireString(parsed.error_description) ?? requireString(parsed.error) ?? rawText;
    throw new Error(description || `Keycloak token request failed with status ${response.status}`);
  }
  return parsed;
}

export function buildSsoLoginResponse(
  config: IdentityServiceConfig,
  query: {
    redirectUri: string;
    state?: string;
    scope?: string;
    organizationId?: string;
    idpHint?: string;
    prompt?: string;
  },
): SsoLoginResponse {
  const params = new URLSearchParams();
  params.set("client_id", config.keycloakClientId);
  params.set("response_type", "code");
  params.set("redirect_uri", query.redirectUri);
  params.set("scope", query.scope || config.keycloakDefaultScope);
  if (query.state) {
    params.set("state", query.state);
  }
  if (query.organizationId) {
    params.set("organization_id", query.organizationId);
  }
  if (query.idpHint) {
    params.set("kc_idp_hint", query.idpHint);
  }
  if (query.prompt) {
    params.set("prompt", query.prompt);
  }

  return {
    provider: "keycloak",
    authorizationUrl: `${config.keycloakAuthorizationEndpoint}?${params.toString()}`,
  };
}

export async function exchangeOAuth2Token(
  config: IdentityServiceConfig,
  requestBody: OAuth2TokenRequest,
): Promise<OAuth2TokenResponse> {
  const grantType = requestBody.grantType;
  const params = new URLSearchParams();
  params.set("grant_type", grantType);
  appendClientCredentials(params, config);

  if (grantType === "authorization_code") {
    const code = requireString(requestBody.code);
    const redirectUri = requireString(requestBody.redirectUri);
    if (!code || !redirectUri) {
      throw new Error("authorization_code flow requires code and redirectUri");
    }
    params.set("code", code);
    params.set("redirect_uri", redirectUri);
    if (requestBody.codeVerifier) {
      params.set("code_verifier", requestBody.codeVerifier);
    }
  } else if (grantType === "refresh_token") {
    const refreshToken = requireString(requestBody.refreshToken);
    if (!refreshToken) {
      throw new Error("refresh_token flow requires refreshToken");
    }
    params.set("refresh_token", refreshToken);
  } else if (grantType === "password") {
    const username = requireString(requestBody.username);
    const password = requireString(requestBody.password);
    if (!username || !password) {
      throw new Error("password flow requires username and password");
    }
    params.set("username", username);
    params.set("password", password);
    params.set("scope", requestBody.scope || config.keycloakDefaultScope);
  } else if (grantType === "client_credentials") {
    params.set("scope", requestBody.scope || config.keycloakDefaultScope);
  } else {
    throw new Error("unsupported grant type");
  }

  const parsed = await postToken(config, params);
  const accessToken = requireString(parsed.access_token);
  const tokenType = requireString(parsed.token_type);
  const expiresIn = Number(parsed.expires_in);
  if (!accessToken || !tokenType || !Number.isFinite(expiresIn)) {
    throw new Error("Keycloak token response missing required fields");
  }

  return {
    accessToken,
    tokenType,
    expiresInSeconds: expiresIn,
    refreshToken: requireString(parsed.refresh_token) ?? undefined,
    refreshExpiresInSeconds: Number.isFinite(Number(parsed.refresh_expires_in))
      ? Number(parsed.refresh_expires_in)
      : undefined,
    idToken: requireString(parsed.id_token) ?? undefined,
    scope: requireString(parsed.scope) ?? undefined,
  };
}

export async function verifyKeycloakAccessToken(
  config: IdentityServiceConfig,
  token: string,
): Promise<{
  subject: string;
  organizationId?: string;
  email?: string;
  fullName?: string;
  scopes: string[];
}> {
  const jwks = getJwks(config);
  const { payload } = await jwtVerify(token, jwks, {
    issuer: config.keycloakIssuer,
  });

  const subject = requireString(payload.sub);
  if (!subject) {
    throw new Error("token missing subject");
  }

  const audience = payload.aud;
  const audienceMatches = Array.isArray(audience)
    ? audience.includes(config.keycloakClientId)
    : audience === config.keycloakClientId;
  const azpMatches = requireString(payload.azp) === config.keycloakClientId;
  if (!audienceMatches && !azpMatches) {
    throw new Error("token audience mismatch");
  }

  return {
    subject,
    organizationId: extractOrganizationId(payload) ?? undefined,
    email: requireString(payload.email) ?? undefined,
    fullName:
      requireString(payload.name) ?? requireString(payload.preferred_username) ?? undefined,
    scopes: parseScope(payload.scope),
  };
}

export async function fetchKeycloakUserInfo(
  config: IdentityServiceConfig,
  token: string,
): Promise<{
  subject: string;
  email?: string;
  fullName?: string;
}> {
  const response = await fetch(config.keycloakUserInfoEndpoint, {
    headers: {
      authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) {
    throw new Error(`Keycloak userinfo failed with status ${response.status}`);
  }
  const payload = asRecord(await response.json());
  const subject = requireString(payload.sub);
  if (!subject) {
    throw new Error("userinfo missing subject");
  }
  return {
    subject,
    email: requireString(payload.email) ?? undefined,
    fullName:
      requireString(payload.name) ?? requireString(payload.preferred_username) ?? undefined,
  };
}
