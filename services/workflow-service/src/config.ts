import { resolve } from "node:path";

export type WorkflowExecutionEngine = "local" | "temporal";

export interface WorkflowServiceConfig {
  serviceName: string;
  host: string;
  port: number;
  dataDir: string;
  sqlitePath: string;
  internalToken: string;
  ragServiceUrl: string;
  usageServiceUrl: string;
  pollIntervalMs: number;
  maxRunsPerPoll: number;
  executionEngine: WorkflowExecutionEngine;
  temporalAddress: string;
  temporalNamespace: string;
  temporalTaskQueue: string;
  temporalStartWorker: boolean;
  temporalWorkflowExecutionTimeoutSeconds: number;
  temporalActivityStartToCloseSeconds: number;
  temporalMaxConcurrentActivities: number;
  kafkaConsumerGroupId: string;
}

export function loadConfig(): WorkflowServiceConfig {
  const dataDir = process.env.NEUROFLOW_WORKFLOW_DATA_DIR ?? resolve(__dirname, "../data");
  const executionEngine =
    process.env.NEUROFLOW_WORKFLOW_EXECUTION_ENGINE === "temporal" ? "temporal" : "local";
  return {
    serviceName: "neuroflow-workflow-service",
    host: process.env.NEUROFLOW_WORKFLOW_HOST ?? "0.0.0.0",
    port: Number(process.env.NEUROFLOW_WORKFLOW_PORT ?? "8094"),
    dataDir,
    sqlitePath: resolve(dataDir, "workflow.sqlite3"),
    internalToken: process.env.NEUROFLOW_INTERNAL_TOKEN ?? "neuroflow-internal-dev-token",
    ragServiceUrl: process.env.NEUROFLOW_RAG_SERVICE_URL ?? "http://localhost:8082",
    usageServiceUrl: process.env.NEUROFLOW_USAGE_SERVICE_URL ?? "http://localhost:8093",
    pollIntervalMs: Number(process.env.NEUROFLOW_WORKFLOW_POLL_INTERVAL_MS ?? "2000"),
    maxRunsPerPoll: Number(process.env.NEUROFLOW_WORKFLOW_MAX_RUNS_PER_POLL ?? "10"),
    executionEngine,
    temporalAddress: process.env.NEUROFLOW_TEMPORAL_ADDRESS ?? "localhost:7233",
    temporalNamespace: process.env.NEUROFLOW_TEMPORAL_NAMESPACE ?? "default",
    temporalTaskQueue: process.env.NEUROFLOW_TEMPORAL_TASK_QUEUE ?? "neuroflow-workflows",
    temporalStartWorker: process.env.NEUROFLOW_TEMPORAL_START_WORKER !== "false",
    temporalWorkflowExecutionTimeoutSeconds: Number(
      process.env.NEUROFLOW_TEMPORAL_WORKFLOW_TIMEOUT_SECONDS ?? "259200",
    ),
    temporalActivityStartToCloseSeconds: Number(
      process.env.NEUROFLOW_TEMPORAL_ACTIVITY_TIMEOUT_SECONDS ?? "120",
    ),
    temporalMaxConcurrentActivities: Number(
      process.env.NEUROFLOW_TEMPORAL_MAX_CONCURRENT_ACTIVITIES ?? "50",
    ),
    kafkaConsumerGroupId:
      process.env.NEUROFLOW_WORKFLOW_KAFKA_GROUP_ID ?? "neuroflow-workflow-trigger-consumer",
  };
}
