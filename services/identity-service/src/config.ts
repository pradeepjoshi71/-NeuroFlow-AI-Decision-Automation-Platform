import { resolve } from "node:path";

export interface IdentityServiceConfig {
  serviceName: string;
  host: string;
  port: number;
  dataDir: string;
  sqlitePath: string;
  internalToken: string;
  authProvider: "local" | "keycloak";
  jwtSecret: string;
  jwtTtlSeconds: number;
  keycloakBaseUrl: string;
  keycloakRealm: string;
  keycloakClientId: string;
  keycloakClientSecret: string;
  keycloakDefaultScope: string;
  keycloakIssuer: string;
  keycloakTokenEndpoint: string;
  keycloakAuthorizationEndpoint: string;
  keycloakJwksUrl: string;
  keycloakUserInfoEndpoint: string;
}

export function loadConfig(): IdentityServiceConfig {
  const dataDir = process.env.NEUROFLOW_IDENTITY_DATA_DIR ?? resolve(__dirname, "../data");
  const keycloakBaseUrl = process.env.NEUROFLOW_KEYCLOAK_BASE_URL ?? "http://localhost:8080";
  const keycloakRealm = process.env.NEUROFLOW_KEYCLOAK_REALM ?? "neuroflow";
  const keycloakIssuer = `${keycloakBaseUrl}/realms/${keycloakRealm}`;
  return {
    serviceName: "neuroflow-identity-service",
    host: process.env.NEUROFLOW_IDENTITY_HOST ?? "0.0.0.0",
    port: Number(process.env.NEUROFLOW_IDENTITY_PORT ?? "8091"),
    dataDir,
    sqlitePath: resolve(dataDir, "identity.sqlite3"),
    internalToken: process.env.NEUROFLOW_INTERNAL_TOKEN ?? "neuroflow-internal-dev-token",
    authProvider: process.env.NEUROFLOW_IDENTITY_AUTH_PROVIDER === "keycloak" ? "keycloak" : "local",
    jwtSecret: process.env.NEUROFLOW_JWT_SECRET ?? "neuroflow-dev-secret-change-me",
    jwtTtlSeconds: Number(process.env.NEUROFLOW_JWT_TTL_SECONDS ?? "43200"),
    keycloakBaseUrl,
    keycloakRealm,
    keycloakClientId: process.env.NEUROFLOW_KEYCLOAK_CLIENT_ID ?? "neuroflow-gateway",
    keycloakClientSecret: process.env.NEUROFLOW_KEYCLOAK_CLIENT_SECRET ?? "neuroflow-client-secret",
    keycloakDefaultScope: process.env.NEUROFLOW_KEYCLOAK_DEFAULT_SCOPE ?? "openid profile email",
    keycloakIssuer,
    keycloakTokenEndpoint: `${keycloakIssuer}/protocol/openid-connect/token`,
    keycloakAuthorizationEndpoint: `${keycloakIssuer}/protocol/openid-connect/auth`,
    keycloakJwksUrl: `${keycloakIssuer}/protocol/openid-connect/certs`,
    keycloakUserInfoEndpoint: `${keycloakIssuer}/protocol/openid-connect/userinfo`,
  };
}
