import type { WorkflowDefinition, WorkflowRunRecord } from "@neuroflow/contracts";
import { Client, Connection, WorkflowExecutionAlreadyStartedError } from "@temporalio/client";
import { NativeConnection, Worker } from "@temporalio/worker";

import type { WorkflowServiceConfig } from "../config";
import { WorkflowRepository } from "../repository";
import { createTemporalActivities } from "./activities";
import type { DurableWorkflowInput } from "./types";

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

type TemporalLogger = {
  error: Function;
  warn?: Function;
  info?: Function;
};

export class TemporalWorkflowOrchestrator {
  private readonly config: WorkflowServiceConfig;
  private readonly repository: WorkflowRepository;
  private clientConnection: Connection | null = null;
  private workerConnection: NativeConnection | null = null;
  private client: Client | null = null;
  private worker: Worker | null = null;
  private workerRunPromise: Promise<void> | null = null;
  private initialized = false;

  constructor(config: WorkflowServiceConfig, repository: WorkflowRepository) {
    this.config = config;
    this.repository = repository;
  }

  async start(log: TemporalLogger): Promise<void> {
    if (this.initialized) {
      return;
    }

    this.clientConnection = await Connection.connect({
      address: this.config.temporalAddress,
    });
    this.client = new Client({
      connection: this.clientConnection,
      namespace: this.config.temporalNamespace,
      identity: `${this.config.serviceName}-${process.pid}`,
    });

    if (this.config.temporalStartWorker) {
      this.workerConnection = await NativeConnection.connect({
        address: this.config.temporalAddress,
      });
      this.worker = await Worker.create({
        connection: this.workerConnection,
        namespace: this.config.temporalNamespace,
        taskQueue: this.config.temporalTaskQueue,
        workflowsPath: require.resolve("./workflows"),
        activities: createTemporalActivities(this.repository, this.config),
        maxConcurrentActivityTaskExecutions: Math.max(
          1,
          this.config.temporalMaxConcurrentActivities,
        ),
      });
      this.workerRunPromise = this.worker.run().catch((error) => {
        log.error({ error }, "temporal worker exited with error");
        throw error;
      });
    }

    this.initialized = true;
    if (log.info) {
      log.info(
        {
          temporalAddress: this.config.temporalAddress,
          temporalNamespace: this.config.temporalNamespace,
          temporalTaskQueue: this.config.temporalTaskQueue,
          temporalStartWorker: this.config.temporalStartWorker,
        },
        "temporal orchestrator ready",
      );
    }
  }

  async stop(log: TemporalLogger): Promise<void> {
    if (!this.initialized) {
      return;
    }

    if (this.worker) {
      await this.worker.shutdown();
    }
    if (this.workerRunPromise) {
      try {
        await this.workerRunPromise;
      } catch (error) {
        log.error({ error }, "temporal worker shutdown completed with error");
      }
    }

    try {
      await this.workerConnection?.close();
    } catch {
      // noop
    }
    try {
      await this.clientConnection?.close();
    } catch {
      // noop
    }

    this.worker = null;
    this.workerRunPromise = null;
    this.client = null;
    this.workerConnection = null;
    this.clientConnection = null;
    this.initialized = false;
  }

  async startRun(workflow: WorkflowDefinition, run: WorkflowRunRecord): Promise<void> {
    if (!this.client) {
      throw new Error("temporal client is not initialized");
    }

    const runPayload = asRecord(run.payload);
    const eventPayload = asRecord(runPayload.payload);
    const input: DurableWorkflowInput = {
      runId: run.id,
      workflow,
      runPayload,
      eventPayload,
      initialAttempt: Math.max(1, run.attempt),
      maxAttempts: Math.max(1, run.maxAttempts),
      retryPolicy: workflow.retryPolicy,
      activityStartToCloseSeconds: Math.max(
        1,
        this.config.temporalActivityStartToCloseSeconds,
      ),
    };

    try {
      await this.client.workflow.start("neuroflowDurableWorkflow", {
        args: [input],
        workflowId: `neuroflow-workflow-run-${run.id}`,
        taskQueue: this.config.temporalTaskQueue,
        workflowExecutionTimeout: `${Math.max(
          60,
          this.config.temporalWorkflowExecutionTimeoutSeconds,
        )}s`,
        memo: {
          organizationId: workflow.organizationId,
          workflowId: workflow.id,
          runId: run.id,
        },
      });
    } catch (error) {
      if (error instanceof WorkflowExecutionAlreadyStartedError) {
        return;
      }
      throw error;
    }
  }
}
