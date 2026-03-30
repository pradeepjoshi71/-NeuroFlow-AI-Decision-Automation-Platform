import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type {
  WorkflowActionDefinition,
  WorkflowCondition,
  WorkflowDefinition,
  WorkflowRetryPolicy,
  WorkflowRunRecord,
  WorkflowRunStatus,
  WorkflowStatus,
  WorkflowTriggerDefinition,
  WorkflowTriggerType,
} from "@neuroflow/contracts";

type SqlWorkflowRow = {
  id: string;
  organizationId: string;
  name: string;
  description: string | null;
  status: WorkflowStatus;
  triggerJson: string;
  conditionsJson: string;
  actionsJson: string;
  retryPolicyJson: string;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
};

type SqlRunRow = {
  id: string;
  workflowId: string;
  organizationId: string;
  triggerType: WorkflowTriggerType;
  eventName: string | null;
  status: WorkflowRunStatus;
  attempt: number;
  maxAttempts: number;
  payloadJson: string;
  actionResultsJson: string;
  errorMessage: string | null;
  nextAttemptAt: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
};

function nowIso(): string {
  return new Date().toISOString();
}

function parseJson<T>(value: string): T {
  return JSON.parse(value) as T;
}

export class WorkflowRepository {
  private readonly db: DatabaseSync;

  constructor(sqlitePath: string) {
    mkdirSync(dirname(sqlitePath), { recursive: true });
    this.db = new DatabaseSync(sqlitePath);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS workflows (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        status TEXT NOT NULL,
        trigger_json TEXT NOT NULL,
        conditions_json TEXT NOT NULL,
        actions_json TEXT NOT NULL,
        retry_policy_json TEXT NOT NULL,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS workflow_runs (
        id TEXT PRIMARY KEY,
        workflow_id TEXT NOT NULL,
        organization_id TEXT NOT NULL,
        trigger_type TEXT NOT NULL,
        event_name TEXT,
        status TEXT NOT NULL,
        attempt INTEGER NOT NULL,
        max_attempts INTEGER NOT NULL,
        payload_json TEXT NOT NULL,
        action_results_json TEXT NOT NULL,
        error_message TEXT,
        next_attempt_at TEXT,
        created_at TEXT NOT NULL,
        started_at TEXT,
        completed_at TEXT
      );

      CREATE INDEX IF NOT EXISTS idx_workflows_org_status ON workflows (organization_id, status);
      CREATE INDEX IF NOT EXISTS idx_runs_due ON workflow_runs (status, next_attempt_at, created_at);
      CREATE INDEX IF NOT EXISTS idx_runs_workflow ON workflow_runs (workflow_id, created_at);
    `);
  }

  createWorkflow(input: {
    organizationId: string;
    name: string;
    description: string | null;
    status: WorkflowStatus;
    trigger: WorkflowTriggerDefinition;
    conditions: WorkflowCondition[];
    actions: WorkflowActionDefinition[];
    retryPolicy: WorkflowRetryPolicy;
    createdBy: string;
  }): WorkflowDefinition {
    const workflow: WorkflowDefinition = {
      id: randomUUID(),
      organizationId: input.organizationId,
      name: input.name,
      description: input.description,
      status: input.status,
      trigger: input.trigger,
      conditions: input.conditions,
      actions: input.actions,
      retryPolicy: input.retryPolicy,
      createdBy: input.createdBy,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    this.db
      .prepare(
        `
        INSERT INTO workflows (
          id, organization_id, name, description, status, trigger_json,
          conditions_json, actions_json, retry_policy_json, created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        workflow.id,
        workflow.organizationId,
        workflow.name,
        workflow.description,
        workflow.status,
        JSON.stringify(workflow.trigger),
        JSON.stringify(workflow.conditions),
        JSON.stringify(workflow.actions),
        JSON.stringify(workflow.retryPolicy),
        workflow.createdBy,
        workflow.createdAt,
        workflow.updatedAt,
      );
    return workflow;
  }

  updateWorkflow(input: {
    organizationId: string;
    workflowId: string;
    name: string;
    description: string | null;
    status: WorkflowStatus;
    trigger: WorkflowTriggerDefinition;
    conditions: WorkflowCondition[];
    actions: WorkflowActionDefinition[];
    retryPolicy: WorkflowRetryPolicy;
  }): WorkflowDefinition | null {
    const existing = this.getWorkflow(input.organizationId, input.workflowId);
    if (!existing) {
      return null;
    }
    const updated: WorkflowDefinition = {
      ...existing,
      name: input.name,
      description: input.description,
      status: input.status,
      trigger: input.trigger,
      conditions: input.conditions,
      actions: input.actions,
      retryPolicy: input.retryPolicy,
      updatedAt: nowIso(),
    };
    this.db
      .prepare(
        `
        UPDATE workflows
        SET name = ?, description = ?, status = ?, trigger_json = ?,
            conditions_json = ?, actions_json = ?, retry_policy_json = ?, updated_at = ?
        WHERE id = ? AND organization_id = ?
      `,
      )
      .run(
        updated.name,
        updated.description,
        updated.status,
        JSON.stringify(updated.trigger),
        JSON.stringify(updated.conditions),
        JSON.stringify(updated.actions),
        JSON.stringify(updated.retryPolicy),
        updated.updatedAt,
        updated.id,
        updated.organizationId,
      );
    return updated;
  }

  listWorkflows(organizationId: string): WorkflowDefinition[] {
    return this.db
      .prepare(
        `
        SELECT
          id,
          organization_id AS organizationId,
          name,
          description,
          status,
          trigger_json AS triggerJson,
          conditions_json AS conditionsJson,
          actions_json AS actionsJson,
          retry_policy_json AS retryPolicyJson,
          created_by AS createdBy,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM workflows
        WHERE organization_id = ?
        ORDER BY created_at ASC
      `,
      )
      .all(organizationId)
      .map((row) => this.mapWorkflowRow(row as unknown as SqlWorkflowRow));
  }

  getWorkflow(organizationId: string, workflowId: string): WorkflowDefinition | null {
    const row = this.db
      .prepare(
        `
        SELECT
          id,
          organization_id AS organizationId,
          name,
          description,
          status,
          trigger_json AS triggerJson,
          conditions_json AS conditionsJson,
          actions_json AS actionsJson,
          retry_policy_json AS retryPolicyJson,
          created_by AS createdBy,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM workflows
        WHERE organization_id = ? AND id = ?
      `,
      )
      .get(organizationId, workflowId) as SqlWorkflowRow | undefined;
    return row ? this.mapWorkflowRow(row) : null;
  }

  listActiveEventWorkflows(organizationId: string, eventName: string): WorkflowDefinition[] {
    return this.listWorkflows(organizationId).filter(
      (workflow) =>
        workflow.status === "active" &&
        workflow.trigger.type === "event" &&
        workflow.trigger.eventName === eventName,
    );
  }

  enqueueRun(input: {
    workflow: WorkflowDefinition;
    triggerType: WorkflowTriggerType;
    eventName: string | null;
    payload: Record<string, unknown>;
  }): WorkflowRunRecord {
    const run: WorkflowRunRecord = {
      id: randomUUID(),
      workflowId: input.workflow.id,
      organizationId: input.workflow.organizationId,
      triggerType: input.triggerType,
      eventName: input.eventName,
      status: "queued",
      attempt: 0,
      maxAttempts: input.workflow.retryPolicy.maxAttempts,
      payload: input.payload,
      actionResults: [],
      errorMessage: null,
      nextAttemptAt: nowIso(),
      createdAt: nowIso(),
      startedAt: null,
      completedAt: null,
    };
    this.db
      .prepare(
        `
        INSERT INTO workflow_runs (
          id, workflow_id, organization_id, trigger_type, event_name, status, attempt,
          max_attempts, payload_json, action_results_json, error_message, next_attempt_at,
          created_at, started_at, completed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        run.id,
        run.workflowId,
        run.organizationId,
        run.triggerType,
        run.eventName,
        run.status,
        run.attempt,
        run.maxAttempts,
        JSON.stringify(run.payload),
        JSON.stringify(run.actionResults),
        run.errorMessage,
        run.nextAttemptAt,
        run.createdAt,
        run.startedAt,
        run.completedAt,
      );
    return run;
  }

  claimDueRuns(limit: number): WorkflowRunRecord[] {
    const dueRows = this.db
      .prepare(
        `
        SELECT
          id,
          workflow_id AS workflowId,
          organization_id AS organizationId,
          trigger_type AS triggerType,
          event_name AS eventName,
          status,
          attempt,
          max_attempts AS maxAttempts,
          payload_json AS payloadJson,
          action_results_json AS actionResultsJson,
          error_message AS errorMessage,
          next_attempt_at AS nextAttemptAt,
          created_at AS createdAt,
          started_at AS startedAt,
          completed_at AS completedAt
        FROM workflow_runs
        WHERE status = 'queued'
          AND (next_attempt_at IS NULL OR next_attempt_at <= ?)
        ORDER BY created_at ASC
        LIMIT ?
      `,
      )
      .all(nowIso(), limit) as unknown as SqlRunRow[];

    const claimedRuns: WorkflowRunRecord[] = [];
    for (const row of dueRows) {
      const startedAt = nowIso();
      const changed = this.db
        .prepare(
          `
          UPDATE workflow_runs
          SET status = 'running', attempt = attempt + 1, started_at = ?
          WHERE id = ? AND status = 'queued'
        `,
        )
        .run(startedAt, row.id);
      if (changed.changes > 0) {
        claimedRuns.push({
          ...this.mapRunRow({
            ...row,
            status: "running",
            attempt: row.attempt + 1,
            startedAt,
          }),
        });
      }
    }
    return claimedRuns;
  }

  completeRunSuccess(runId: string, actionResults: Array<Record<string, unknown>>): void {
    this.db
      .prepare(
        `
        UPDATE workflow_runs
        SET status = 'succeeded', action_results_json = ?, error_message = NULL,
            next_attempt_at = NULL, completed_at = ?
        WHERE id = ?
      `,
      )
      .run(JSON.stringify(actionResults), nowIso(), runId);
  }

  completeRunSkipped(runId: string, reason: string): void {
    this.db
      .prepare(
        `
        UPDATE workflow_runs
        SET status = 'skipped', error_message = ?, completed_at = ?, next_attempt_at = NULL
        WHERE id = ?
      `,
      )
      .run(reason, nowIso(), runId);
  }

  rescheduleRun(
    runId: string,
    actionResults: Array<Record<string, unknown>>,
    errorMessage: string,
    nextAttemptAt: string,
  ): void {
    this.db
      .prepare(
        `
        UPDATE workflow_runs
        SET status = 'queued', action_results_json = ?, error_message = ?, next_attempt_at = ?
        WHERE id = ?
      `,
      )
      .run(JSON.stringify(actionResults), errorMessage, nextAttemptAt, runId);
  }

  setRunAttempt(runId: string, attempt: number): void {
    this.db
      .prepare(
        `
        UPDATE workflow_runs
        SET attempt = ?, status = 'running'
        WHERE id = ?
      `,
      )
      .run(attempt, runId);
  }

  failRun(
    runId: string,
    actionResults: Array<Record<string, unknown>>,
    errorMessage: string,
  ): void {
    this.db
      .prepare(
        `
        UPDATE workflow_runs
        SET status = 'failed', action_results_json = ?, error_message = ?, next_attempt_at = NULL,
            completed_at = ?
        WHERE id = ?
      `,
      )
      .run(JSON.stringify(actionResults), errorMessage, nowIso(), runId);
  }

  listWorkflowRuns(organizationId: string, workflowId: string): WorkflowRunRecord[] {
    return this.db
      .prepare(
        `
        SELECT
          id,
          workflow_id AS workflowId,
          organization_id AS organizationId,
          trigger_type AS triggerType,
          event_name AS eventName,
          status,
          attempt,
          max_attempts AS maxAttempts,
          payload_json AS payloadJson,
          action_results_json AS actionResultsJson,
          error_message AS errorMessage,
          next_attempt_at AS nextAttemptAt,
          created_at AS createdAt,
          started_at AS startedAt,
          completed_at AS completedAt
        FROM workflow_runs
        WHERE organization_id = ? AND workflow_id = ?
        ORDER BY created_at DESC
      `,
      )
      .all(organizationId, workflowId)
      .map((row) => this.mapRunRow(row as unknown as SqlRunRow));
  }

  private mapWorkflowRow(row: SqlWorkflowRow): WorkflowDefinition {
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      description: row.description,
      status: row.status,
      trigger: parseJson<WorkflowTriggerDefinition>(row.triggerJson),
      conditions: parseJson<WorkflowCondition[]>(row.conditionsJson),
      actions: parseJson<WorkflowActionDefinition[]>(row.actionsJson),
      retryPolicy: parseJson<WorkflowRetryPolicy>(row.retryPolicyJson),
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  private mapRunRow(row: SqlRunRow): WorkflowRunRecord {
    return {
      id: row.id,
      workflowId: row.workflowId,
      organizationId: row.organizationId,
      triggerType: row.triggerType,
      eventName: row.eventName,
      status: row.status,
      attempt: row.attempt,
      maxAttempts: row.maxAttempts,
      payload: parseJson<Record<string, unknown>>(row.payloadJson),
      actionResults: parseJson<Array<Record<string, unknown>>>(row.actionResultsJson),
      errorMessage: row.errorMessage,
      nextAttemptAt: row.nextAttemptAt,
      createdAt: row.createdAt,
      startedAt: row.startedAt,
      completedAt: row.completedAt,
    };
  }
}
