import type { WorkflowActionDefinition, WorkflowDefinition } from "@neuroflow/contracts";

import type { WorkflowServiceConfig } from "../config";
import { WorkflowRepository } from "../repository";
import type { TemporalActivities, TemporalExecuteActionInput } from "./types";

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

async function executeWebhookAction(
  input: TemporalExecuteActionInput,
  context: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const renderedConfig = renderConfigValue(input.action.config, context) as Record<string, unknown>;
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
    workflowId: input.workflow.id,
    runId: input.runId,
    phase: input.phase,
    payload: input.eventPayload,
    event: input.runPayload,
    compensationForActionName: input.compensationForActionName ?? null,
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

async function executeRagQueryAction(
  config: WorkflowServiceConfig,
  workflow: WorkflowDefinition,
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
  const response = await fetch(`${config.ragServiceUrl}/v1/tenants/${workflow.organizationId}/query`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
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

async function executeUsageEventAction(
  config: WorkflowServiceConfig,
  input: TemporalExecuteActionInput,
  context: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const renderedConfig = renderConfigValue(input.action.config, context) as Record<string, unknown>;
  const operation = requireString(renderedConfig.operation);
  if (!operation) {
    throw new Error("usage_event action requires config.operation");
  }
  const unitsValue =
    typeof renderedConfig.units === "number" ? renderedConfig.units : Number(renderedConfig.units ?? 1);
  const body = {
    organizationId: input.workflow.organizationId,
    actorType: "system",
    actorId: input.runId,
    service: "workflow-service",
    operation,
    units: Number.isFinite(unitsValue) ? unitsValue : 1,
    metadata:
      typeof renderedConfig.metadata === "object" && renderedConfig.metadata !== null
        ? renderedConfig.metadata
        : {
            workflowId: input.workflow.id,
            runId: input.runId,
            phase: input.phase,
          },
  };
  const response = await fetch(`${config.usageServiceUrl}/v1/internal/events`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-internal-token": config.internalToken,
    },
    body: JSON.stringify(body),
  });
  const rawText = await response.text();
  if (!response.ok) {
    throw new Error(`usage_event failed with status ${response.status}: ${rawText}`);
  }
  return JSON.parse(rawText) as Record<string, unknown>;
}

async function executeAction(
  config: WorkflowServiceConfig,
  input: TemporalExecuteActionInput,
): Promise<Record<string, unknown>> {
  const context = {
    workflow: input.workflow,
    run: {
      id: input.runId,
      attempt: input.attempt,
      maxAttempts: input.maxAttempts,
    },
    payload: asRecord(input.eventPayload),
    event: asRecord(input.runPayload),
    phase: input.phase,
    compensationForActionName: input.compensationForActionName ?? null,
  };
  switch (input.action.type) {
    case "webhook":
      return executeWebhookAction(input, context);
    case "rag_query":
      return executeRagQueryAction(config, input.workflow, input.action, context);
    case "usage_event":
      return executeUsageEventAction(config, input, context);
    default:
      throw new Error(`unsupported action type: ${input.action.type}`);
  }
}

export function createTemporalActivities(
  repository: WorkflowRepository,
  config: WorkflowServiceConfig,
): TemporalActivities {
  return {
    async setRunAttempt(runId: string, attempt: number): Promise<void> {
      repository.setRunAttempt(runId, attempt);
    },
    async executeAction(input: TemporalExecuteActionInput): Promise<Record<string, unknown>> {
      return executeAction(config, input);
    },
    async completeRunSuccess(
      runId: string,
      actionResults: Array<Record<string, unknown>>,
    ): Promise<void> {
      repository.completeRunSuccess(runId, actionResults);
    },
    async failRun(
      runId: string,
      actionResults: Array<Record<string, unknown>>,
      errorMessage: string,
    ): Promise<void> {
      repository.failRun(runId, actionResults, errorMessage);
    },
  };
}
