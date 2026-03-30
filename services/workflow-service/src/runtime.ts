import type {
  CreateWorkflowRequest,
  ManualWorkflowTriggerRequest,
  UpdateWorkflowRequest,
  WorkflowActionDefinition,
  WorkflowCondition,
  WorkflowDefinition,
  WorkflowEventDispatchResponse,
  WorkflowEventRequest,
  WorkflowRetryPolicy,
  WorkflowRunRecord,
  WorkflowStatus,
  WorkflowTriggerDefinition,
} from "@neuroflow/contracts";

import { WORKFLOW_ACTION_TYPES, WORKFLOW_STATUSES } from "@neuroflow/contracts";

import type { WorkflowServiceConfig } from "./config";
import { WorkflowRepository } from "./repository";
import { TemporalWorkflowOrchestrator } from "./temporal/orchestrator";

const DEFAULT_RETRY_POLICY: WorkflowRetryPolicy = {
  maxAttempts: 3,
  initialDelaySeconds: 5,
  backoffMultiplier: 2,
};

function requireString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function getByPath(payload: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce<unknown>((current, segment) => {
    if (typeof current !== "object" || current === null) {
      return undefined;
    }
    return (current as Record<string, unknown>)[segment];
  }, payload);
}

function interpolateTemplate(template: string, context: Record<string, unknown>): string {
  return template.replace(/\{\{\s*([^}]+)\s*\}\}/g, (_, rawPath: string) => {
    const value = getByPath(context, rawPath.trim());
    if (value === undefined || value === null) {
      return "";
    }
    if (typeof value === "object") {
      return JSON.stringify(value);
    }
    return String(value);
  });
}

function renderConfigValue(value: unknown, context: Record<string, unknown>): unknown {
  if (typeof value === "string") {
    return interpolateTemplate(value, context);
  }
  if (Array.isArray(value)) {
    return value.map((item) => renderConfigValue(item, context));
  }
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, nestedValue]) => [key, renderConfigValue(nestedValue, context)]),
    );
  }
  return value;
}

function addSeconds(timestamp: Date, seconds: number): string {
  return new Date(timestamp.getTime() + seconds * 1000).toISOString();
}

function evaluateCondition(condition: WorkflowCondition, payload: Record<string, unknown>): boolean {
  const actualValue = getByPath(payload, condition.field);
  switch (condition.operator) {
    case "exists":
      return actualValue !== undefined && actualValue !== null && actualValue !== "";
    case "equals":
      return actualValue === condition.value;
    case "contains":
      if (typeof actualValue === "string") {
        return typeof condition.value === "string" && actualValue.includes(condition.value);
      }
      if (Array.isArray(actualValue)) {
        return actualValue.includes(condition.value);
      }
      return false;
    case "gt":
      return typeof actualValue === "number" && typeof condition.value === "number"
        ? actualValue > condition.value
        : false;
    case "lt":
      return typeof actualValue === "number" && typeof condition.value === "number"
        ? actualValue < condition.value
        : false;
    default:
      return false;
  }
}

function validateTrigger(trigger: WorkflowTriggerDefinition): void {
  if (!trigger || (trigger.type !== "event" && trigger.type !== "manual")) {
    throw new Error("workflow trigger.type must be event or manual");
  }
  if (trigger.type === "event" && !requireString(trigger.eventName)) {
    throw new Error("event trigger requires eventName");
  }
}

function validateActions(actions: WorkflowActionDefinition[]): void {
  if (!Array.isArray(actions) || actions.length === 0) {
    throw new Error("workflow must define at least one action");
  }
  for (const action of actions) {
    if (!WORKFLOW_ACTION_TYPES.includes(action.type)) {
      throw new Error(`unsupported action type: ${action.type}`);
    }
    if (!requireString(action.name)) {
      throw new Error("each action requires a name");
    }
  }
}

function normalizeRetryPolicy(input?: Partial<WorkflowRetryPolicy>): WorkflowRetryPolicy {
  return {
    maxAttempts: Math.max(1, Number(input?.maxAttempts ?? DEFAULT_RETRY_POLICY.maxAttempts)),
    initialDelaySeconds: Math.max(
      1,
      Number(input?.initialDelaySeconds ?? DEFAULT_RETRY_POLICY.initialDelaySeconds),
    ),
    backoffMultiplier: Math.max(
      1,
      Number(input?.backoffMultiplier ?? DEFAULT_RETRY_POLICY.backoffMultiplier),
    ),
  };
}

export class WorkflowRuntime {
  private readonly repository: WorkflowRepository;
  private readonly config: WorkflowServiceConfig;
  private readonly temporalOrchestrator: TemporalWorkflowOrchestrator | null;
  private timer: NodeJS.Timeout | null = null;
  private workerActive = false;

  constructor(repository: WorkflowRepository, config: WorkflowServiceConfig) {
    this.repository = repository;
    this.config = config;
    this.temporalOrchestrator =
      config.executionEngine === "temporal"
        ? new TemporalWorkflowOrchestrator(config, repository)
        : null;
  }

  listWorkflows(organizationId: string): WorkflowDefinition[] {
    return this.repository.listWorkflows(organizationId);
  }

  getWorkflow(organizationId: string, workflowId: string): WorkflowDefinition | null {
    return this.repository.getWorkflow(organizationId, workflowId);
  }

  listRuns(organizationId: string, workflowId: string): WorkflowRunRecord[] {
    return this.repository.listWorkflowRuns(organizationId, workflowId);
  }

  createWorkflow(
    organizationId: string,
    createdBy: string,
    body: CreateWorkflowRequest,
  ): WorkflowDefinition {
    const name = requireString(body.name);
    if (!name) {
      throw new Error("workflow name is required");
    }
    if (!body.trigger) {
      throw new Error("workflow trigger is required");
    }
    validateTrigger(body.trigger);
    validateActions(body.actions);
    const status = (body.status ?? "active") as WorkflowStatus;
    if (!WORKFLOW_STATUSES.includes(status)) {
      throw new Error("invalid workflow status");
    }
    return this.repository.createWorkflow({
      organizationId,
      name,
      description: requireString(body.description),
      status,
      trigger: body.trigger,
      conditions: Array.isArray(body.conditions) ? body.conditions : [],
      actions: body.actions,
      retryPolicy: normalizeRetryPolicy(body.retryPolicy),
      createdBy,
    });
  }

  updateWorkflow(
    organizationId: string,
    workflowId: string,
    body: UpdateWorkflowRequest,
  ): WorkflowDefinition | null {
    const existing = this.repository.getWorkflow(organizationId, workflowId);
    if (!existing) {
      return null;
    }
    const updatedTrigger = body.trigger ?? existing.trigger;
    validateTrigger(updatedTrigger);
    const updatedActions = body.actions ?? existing.actions;
    validateActions(updatedActions);
    const updatedStatus = (body.status ?? existing.status) as WorkflowStatus;
    if (!WORKFLOW_STATUSES.includes(updatedStatus)) {
      throw new Error("invalid workflow status");
    }
    return this.repository.updateWorkflow({
      organizationId,
      workflowId,
      name: requireString(body.name) ?? existing.name,
      description:
        body.description === undefined ? existing.description : requireString(body.description),
      status: updatedStatus,
      trigger: updatedTrigger,
      conditions: body.conditions ?? existing.conditions,
      actions: updatedActions,
      retryPolicy: normalizeRetryPolicy({
        ...existing.retryPolicy,
        ...body.retryPolicy,
      }),
    });
  }

  dispatchEvent(body: WorkflowEventRequest): WorkflowEventDispatchResponse {
    if (!requireString(body.organizationId) || !requireString(body.eventName)) {
      throw new Error("organizationId and eventName are required");
    }
    const workflows = this.repository.listActiveEventWorkflows(body.organizationId, body.eventName);
    const payload = asRecord(body.payload);
    const queuedRunIds: string[] = [];
    for (const workflow of workflows) {
      const allConditionsMet = workflow.conditions.every((condition) =>
        evaluateCondition(condition, payload),
      );
      if (!allConditionsMet) {
        continue;
      }
      const run = this.repository.enqueueRun({
        workflow,
        triggerType: "event",
        eventName: body.eventName,
        payload: {
          source: body.source ?? "unknown",
          payload,
          eventName: body.eventName,
        },
      });
      queuedRunIds.push(run.id);
    }
    return {
      matchedWorkflowCount: queuedRunIds.length,
      queuedRunIds,
    };
  }

  triggerWorkflow(
    organizationId: string,
    workflowId: string,
    body: ManualWorkflowTriggerRequest,
  ): WorkflowRunRecord | null {
    const workflow = this.repository.getWorkflow(organizationId, workflowId);
    if (!workflow) {
      return null;
    }
    if (workflow.status !== "active") {
      throw new Error("workflow must be active to be triggered");
    }
    return this.repository.enqueueRun({
      workflow,
      triggerType: "manual",
      eventName: null,
      payload: {
        source: "manual",
        payload: asRecord(body.payload),
      },
    });
  }

  async startWorker(log: { error: Function; warn: Function; info?: Function }): Promise<void> {
    if (this.timer) {
      return;
    }
    if (this.temporalOrchestrator) {
      await this.temporalOrchestrator.start(log);
    }
    this.timer = setInterval(() => {
      void this.processPendingRuns(log);
    }, this.config.pollIntervalMs);
    this.timer.unref();
  }

  async stopWorker(log: { error: Function; warn: Function; info?: Function }): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.temporalOrchestrator) {
      await this.temporalOrchestrator.stop(log);
    }
  }

  private async processPendingRuns(log: { error: Function; warn: Function }): Promise<void> {
    if (this.workerActive) {
      return;
    }
    this.workerActive = true;
    try {
      const runs = this.repository.claimDueRuns(this.config.maxRunsPerPoll);
      for (const run of runs) {
        try {
          if (this.temporalOrchestrator) {
            await this.dispatchRunToTemporal(run, log);
          } else {
            await this.executeRun(run);
          }
        } catch (error) {
          log.error({ error, runId: run.id }, "workflow run processing failed unexpectedly");
        }
      }
    } finally {
      this.workerActive = false;
    }
  }

  private async dispatchRunToTemporal(
    run: WorkflowRunRecord,
    log: { error: Function; warn: Function },
  ): Promise<void> {
    const workflow = this.repository.getWorkflow(run.organizationId, run.workflowId);
    if (!workflow) {
      this.repository.completeRunSkipped(run.id, "workflow not found");
      return;
    }
    if (workflow.status !== "active") {
      this.repository.completeRunSkipped(run.id, "workflow is not active");
      return;
    }
    if (!this.temporalOrchestrator) {
      throw new Error("temporal orchestrator is not initialized");
    }

    try {
      await this.temporalOrchestrator.startRun(workflow, run);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      log.error(
        { error, runId: run.id, workflowId: workflow.id },
        "failed to submit workflow run to Temporal",
      );
      if (run.attempt < run.maxAttempts) {
        const nextDelaySeconds =
          workflow.retryPolicy.initialDelaySeconds *
          Math.pow(workflow.retryPolicy.backoffMultiplier, Math.max(0, run.attempt - 1));
        this.repository.rescheduleRun(run.id, [], errorMessage, addSeconds(new Date(), nextDelaySeconds));
      } else {
        this.repository.failRun(run.id, [], errorMessage);
      }
    }
  }

  private async executeRun(run: WorkflowRunRecord): Promise<void> {
    const workflow = this.repository.getWorkflow(run.organizationId, run.workflowId);
    if (!workflow) {
      this.repository.completeRunSkipped(run.id, "workflow not found");
      return;
    }
    if (workflow.status !== "active") {
      this.repository.completeRunSkipped(run.id, "workflow is not active");
      return;
    }

    const actionResults: Array<Record<string, unknown>> = [];
    const eventPayload = asRecord(run.payload.payload);
    const context = {
      workflow,
      run,
      payload: eventPayload,
      event: run.payload,
    };

    try {
      for (const action of workflow.actions) {
        try {
          const result = await this.executeAction(workflow, run, action, context);
          actionResults.push({
            actionName: action.name,
            actionType: action.type,
            status: "succeeded",
            result,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          actionResults.push({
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
      this.repository.completeRunSuccess(run.id, actionResults);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : String(error);
      if (run.attempt < run.maxAttempts) {
        const nextDelaySeconds =
          workflow.retryPolicy.initialDelaySeconds *
          Math.pow(workflow.retryPolicy.backoffMultiplier, Math.max(0, run.attempt - 1));
        this.repository.rescheduleRun(
          run.id,
          actionResults,
          errorMessage,
          addSeconds(new Date(), nextDelaySeconds),
        );
      } else {
        this.repository.failRun(run.id, actionResults, errorMessage);
      }
    }
  }

  private async executeAction(
    workflow: WorkflowDefinition,
    run: WorkflowRunRecord,
    action: WorkflowActionDefinition,
    context: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    switch (action.type) {
      case "webhook":
        return this.executeWebhookAction(workflow, run, action, context);
      case "rag_query":
        return this.executeRagQueryAction(workflow, run, action, context);
      case "usage_event":
        return this.executeUsageEventAction(workflow, run, action, context);
      default:
        throw new Error(`unsupported action type: ${action.type}`);
    }
  }

  private async executeWebhookAction(
    workflow: WorkflowDefinition,
    run: WorkflowRunRecord,
    action: WorkflowActionDefinition,
    context: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const renderedConfig = renderConfigValue(action.config, context) as Record<string, unknown>;
    const url = requireString(renderedConfig.url);
    if (!url) {
      throw new Error("webhook action requires config.url");
    }
    const method = requireString(renderedConfig.method)?.toUpperCase() ?? "POST";
    const headers =
      typeof renderedConfig.headers === "object" && renderedConfig.headers !== null
        ? (renderedConfig.headers as Record<string, string>)
        : {};
    const body = renderedConfig.body ?? {
      workflowId: workflow.id,
      runId: run.id,
      payload: context.payload,
      event: run.payload,
    };
    const response = await fetch(url, {
      method,
      headers: {
        "content-type": "application/json",
        ...headers,
      },
      body: method === "GET" ? undefined : JSON.stringify(body),
    });
    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(`webhook request failed with status ${response.status}: ${rawText}`);
    }
    return {
      statusCode: response.status,
      responseText: rawText.slice(0, 1000),
    };
  }

  private async executeRagQueryAction(
    workflow: WorkflowDefinition,
    run: WorkflowRunRecord,
    action: WorkflowActionDefinition,
    context: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const renderedConfig = renderConfigValue(action.config, context) as Record<string, unknown>;
    const question = requireString(renderedConfig.questionTemplate);
    if (!question) {
      throw new Error("rag_query action requires config.questionTemplate");
    }
    const body = {
      question,
      top_k:
        typeof renderedConfig.topK === "number" && Number.isFinite(renderedConfig.topK)
          ? renderedConfig.topK
          : 4,
      filters:
        typeof renderedConfig.filters === "object" && renderedConfig.filters !== null
          ? renderedConfig.filters
          : {},
      include_debug: Boolean(renderedConfig.includeDebug),
    };
    const response = await fetch(
      `${this.config.ragServiceUrl}/v1/tenants/${workflow.organizationId}/query`,
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      },
    );
    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(`rag_query failed with status ${response.status}: ${rawText}`);
    }
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    return {
      model: parsed.model,
      answer: parsed.answer,
      citationCount: Array.isArray(parsed.citations) ? parsed.citations.length : 0,
    };
  }

  private async executeUsageEventAction(
    workflow: WorkflowDefinition,
    run: WorkflowRunRecord,
    action: WorkflowActionDefinition,
    context: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const renderedConfig = renderConfigValue(action.config, context) as Record<string, unknown>;
    const operation = requireString(renderedConfig.operation);
    if (!operation) {
      throw new Error("usage_event action requires config.operation");
    }
    const unitsValue =
      typeof renderedConfig.units === "number"
        ? renderedConfig.units
        : Number(renderedConfig.units ?? 1);
    const body = {
      organizationId: workflow.organizationId,
      actorType: "system",
      actorId: run.id,
      service: "workflow-service",
      operation,
      units: Number.isFinite(unitsValue) ? unitsValue : 1,
      metadata:
        typeof renderedConfig.metadata === "object" && renderedConfig.metadata !== null
          ? renderedConfig.metadata
          : {
              workflowId: workflow.id,
              runId: run.id,
            },
    };
    const response = await fetch(`${this.config.usageServiceUrl}/v1/internal/events`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-internal-token": this.config.internalToken,
      },
      body: JSON.stringify(body),
    });
    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(`usage_event failed with status ${response.status}: ${rawText}`);
    }
    return JSON.parse(rawText) as Record<string, unknown>;
  }
}
