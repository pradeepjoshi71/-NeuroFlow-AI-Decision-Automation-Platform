export interface GatewayConfig {
  serviceName: string;
  host: string;
  port: number;
  corsOrigin: string;
  internalToken: string;
  identityServiceUrl: string;
  tenantServiceUrl: string;
  usageServiceUrl: string;
  workflowServiceUrl: string;
  ingestionServiceUrl: string;
  ragServiceUrl: string;
}

export function loadConfig(): GatewayConfig {
  return {
    serviceName: "neuroflow-api-gateway",
    host: process.env.NEUROFLOW_GATEWAY_HOST ?? "0.0.0.0",
    port: Number(process.env.NEUROFLOW_GATEWAY_PORT ?? "8080"),
    corsOrigin: process.env.NEUROFLOW_GATEWAY_CORS_ORIGIN ?? "*",
    internalToken: process.env.NEUROFLOW_INTERNAL_TOKEN ?? "neuroflow-internal-dev-token",
    identityServiceUrl: process.env.NEUROFLOW_IDENTITY_SERVICE_URL ?? "http://localhost:8091",
    tenantServiceUrl: process.env.NEUROFLOW_TENANT_SERVICE_URL ?? "http://localhost:8092",
    usageServiceUrl: process.env.NEUROFLOW_USAGE_SERVICE_URL ?? "http://localhost:8093",
    workflowServiceUrl:
      process.env.NEUROFLOW_WORKFLOW_SERVICE_URL ?? "http://localhost:8094",
    ingestionServiceUrl:
      process.env.NEUROFLOW_INGESTION_SERVICE_URL ?? "http://localhost:8081",
    ragServiceUrl: process.env.NEUROFLOW_RAG_SERVICE_URL ?? "http://localhost:8082",
  };
}
