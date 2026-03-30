import type {
  WorkflowActionDefinition,
  WorkflowDefinition,
  WorkflowRetryPolicy,
} from "@neuroflow/contracts";

export interface DurableWorkflowInput {
  runId: string;
  workflow: WorkflowDefinition;
  runPayload: Record<string, unknown>;
  eventPayload: Record<string, unknown>;
  initialAttempt: number;
  maxAttempts: number;
  retryPolicy: WorkflowRetryPolicy;
  activityStartToCloseSeconds: number;
}

export interface TemporalExecuteActionInput {
  runId: string;
  workflow: WorkflowDefinition;
  action: WorkflowActionDefinition;
  runPayload: Record<string, unknown>;
  eventPayload: Record<string, unknown>;
  attempt: number;
  maxAttempts: number;
  phase: "primary" | "compensation";
  compensationForActionName?: string;
}

export interface TemporalActivities {
  setRunAttempt(runId: string, attempt: number): Promise<void>;
  executeAction(input: TemporalExecuteActionInput): Promise<Record<string, unknown>>;
  completeRunSuccess(runId: string, actionResults: Array<Record<string, unknown>>): Promise<void>;
  failRun(
    runId: string,
    actionResults: Array<Record<string, unknown>>,
    errorMessage: string,
  ): Promise<void>;
}
