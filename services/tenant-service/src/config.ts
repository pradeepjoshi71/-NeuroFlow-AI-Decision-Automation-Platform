import { resolve } from "node:path";

export interface TenantServiceConfig {
  serviceName: string;
  host: string;
  port: number;
  dataDir: string;
  sqlitePath: string;
  internalToken: string;
}

export function loadConfig(): TenantServiceConfig {
  const dataDir = process.env.NEUROFLOW_TENANT_DATA_DIR ?? resolve(__dirname, "../data");
  return {
    serviceName: "neuroflow-tenant-service",
    host: process.env.NEUROFLOW_TENANT_HOST ?? "0.0.0.0",
    port: Number(process.env.NEUROFLOW_TENANT_PORT ?? "8092"),
    dataDir,
    sqlitePath: resolve(dataDir, "tenant.sqlite3"),
    internalToken: process.env.NEUROFLOW_INTERNAL_TOKEN ?? "neuroflow-internal-dev-token",
  };
}
