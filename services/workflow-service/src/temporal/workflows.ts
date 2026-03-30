import type { WorkflowActionDefinition, WorkflowRetryPolicy } from "@neuroflow/contracts";
import { WORKFLOW_ACTION_TYPES } from "@neuroflow/contracts";
import { proxyActivities, sleep } from "@temporalio/workflow";

import type { DurableWorkflowInput, TemporalActivities } from "./types";

const ACTION_TYPE_SET = new Set<string>(WORKFLOW_ACTION_TYPES);

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

function computeBackoffSeconds(retryPolicy: WorkflowRetryPolicy, attempt: number): number {
  const initial = Math.max(1, Number(retryPolicy.initialDelaySeconds || 1));
  const multiplier = Math.max(1, Number(retryPolicy.backoffMultiplier || 1));
  return Math.max(1, Math.round(initial * Math.pow(multiplier, Math.max(0, attempt - 1))));
}

function extractCompensationAction(
  action: WorkflowActionDefinition,
): WorkflowActionDefinition | null {
  const compensation = action.config?.compensation;
  if (!compensation || typeof compensation !== "object") {
    return null;
  }
  const payload = compensation as Record<string, unknown>;
  if (!payload.config || typeof payload.config !== "object") {
    return null;
  }
  const rawType = typeof payload.type === "string" ? payload.type : action.type;
  const type = ACTION_TYPE_SET.has(rawType) ? (rawType as WorkflowActionDefinition["type"]) : action.type;
  const name =
    typeof payload.name === "string" && payload.name.trim().length > 0
      ? payload.name.trim()
      : `Compensate ${action.name}`;

  return {
    name,
    type,
    config: payload.config as Record<string, unknown>,
    continueOnError:
      payload.continueOnError === undefined ? true : Boolean(payload.continueOnError),
  };
}

export async function neuroflowDurableWorkflow(input: DurableWorkflowInput): Promise<void> {
  const activities = proxyActivities<TemporalActivities>({
    startToCloseTimeout: Math.max(1, input.activityStartToCloseSeconds) * 1000,
    retry: {
      maximumAttempts: 1,
    },
  });

  const maxAttempts = Math.max(1, input.maxAttempts);
  let attempt = Math.max(1, input.initialAttempt);
  const actionResults: Array<Record<string, unknown>> = [];

  while (attempt <= maxAttempts) {
    await activities.setRunAttempt(input.runId, attempt);
    const attemptResults: Array<Record<string, unknown>> = [];
    const successfulActions: WorkflowActionDefinition[] = [];
    try {
      for (const action of input.workflow.actions) {
        try {
          const result = await activities.executeAction({
            runId: input.runId,
            workflow: input.workflow,
            action,
            runPayload: input.runPayload,
            eventPayload: input.eventPayload,
            attempt,
            maxAttempts,
            phase: "primary",
          });
          attemptResults.push({
            phase: "primary",
            attempt,
            actionName: action.name,
            actionType: action.type,
            status: "succeeded",
            result,
          });
          successfulActions.push(action);
        } catch (error) {
          const message = toErrorMessage(error);
          attemptResults.push({
            phase: "primary",
            attempt,
            actionName: action.name,
            actionType: action.type,
            status: "failed",
            errorMessage: message,
          });
          if (!action.continueOnError) {
            throw new Error(message);
          }
        }
      }
      actionResults.push(...attemptResults);
      await activities.completeRunSuccess(input.runId, actionResults);
      return;
    } catch (error) {
      const message = toErrorMessage(error);

      for (const successfulAction of [...successfulActions].reverse()) {
        const compensationAction = extractCompensationAction(successfulAction);
        if (!compensationAction) {
          continue;
        }
        try {
          const result = await activities.executeAction({
            runId: input.runId,
            workflow: input.workflow,
            action: compensationAction,
            runPayload: input.runPayload,
            eventPayload: input.eventPayload,
            attempt,
            maxAttempts,
            phase: "compensation",
            compensationForActionName: successfulAction.name,
          });
          attemptResults.push({
            phase: "compensation",
            attempt,
            actionName: compensationAction.name,
            actionType: compensationAction.type,
            compensationForActionName: successfulAction.name,
            status: "succeeded",
            result,
          });
        } catch (compensationError) {
          const compensationMessage = toErrorMessage(compensationError);
          attemptResults.push({
            phase: "compensation",
            attempt,
            actionName: compensationAction.name,
            actionType: compensationAction.type,
            compensationForActionName: successfulAction.name,
            status: "failed",
            errorMessage: compensationMessage,
          });
          if (!compensationAction.continueOnError) {
            break;
          }
        }
      }

      actionResults.push(...attemptResults);
      if (attempt < maxAttempts) {
        const delaySeconds = computeBackoffSeconds(input.retryPolicy, attempt);
        actionResults.push({
          phase: "retry",
          attempt,
          status: "scheduled",
          delaySeconds,
          errorMessage: message,
        });
        await sleep(delaySeconds * 1000);
        attempt += 1;
        continue;
      }
      await activities.failRun(input.runId, actionResults, message);
      return;
    }
  }

  await activities.failRun(input.runId, actionResults, "workflow exhausted retry attempts");
}
