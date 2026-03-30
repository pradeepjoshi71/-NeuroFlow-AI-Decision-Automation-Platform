import { resolve } from "node:path";

export interface UsageServiceConfig {
  serviceName: string;
  host: string;
  port: number;
  dataDir: string;
  sqlitePath: string;
  internalToken: string;
  kafkaConsumerGroupId: string;
}

export function loadConfig(): UsageServiceConfig {
  const dataDir = process.env.NEUROFLOW_USAGE_DATA_DIR ?? resolve(__dirname, "../data");
  return {
    serviceName: "neuroflow-usage-service",
    host: process.env.NEUROFLOW_USAGE_HOST ?? "0.0.0.0",
    port: Number(process.env.NEUROFLOW_USAGE_PORT ?? "8093"),
    dataDir,
    sqlitePath: resolve(dataDir, "usage.sqlite3"),
    internalToken: process.env.NEUROFLOW_INTERNAL_TOKEN ?? "neuroflow-internal-dev-token",
    kafkaConsumerGroupId:
      process.env.NEUROFLOW_USAGE_KAFKA_GROUP_ID ?? "neuroflow-usage-consumer",
  };
}
