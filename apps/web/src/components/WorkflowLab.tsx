import { type FormEvent, useEffect, useMemo, useState } from "react";

import { NeuroflowApiClient } from "../lib/api";
import { coerceConditionValue, formatTimestamp } from "../lib/formatters";
import type {
  CreateWorkflowRequest,
  WorkflowActionType,
  WorkflowConditionOperator,
  WorkflowDefinition,
  WorkflowRunRecord,
  WorkflowStatus,
  WorkflowTriggerType,
} from "../types/domain";
import {
  WORKFLOW_ACTION_TYPES,
  WORKFLOW_CONDITION_OPERATORS,
  WORKFLOW_STATUS_OPTIONS,
  WORKFLOW_TRIGGER_TYPES,
} from "../types/domain";

type BannerTone = "success" | "error" | "info";

interface WorkflowLabProps {
  api: NeuroflowApiClient;
  organizationId: string;
  onMessage: (tone: BannerTone, message: string) => void;
}

const DEFAULT_ACTION_CONFIG: Record<WorkflowActionType, string> = {
  webhook: JSON.stringify(
    {
      url: "https://example.com/hooks/neuroflow",
      method: "POST",
      body: {
        workflow: "{{workflow.name}}",
        eventName: "{{event.eventName}}",
      },
    },
    null,
    2,
  ),
  rag_query: JSON.stringify(
    {
      questionTemplate: "Summarize risk events related to {{payload.fileName}}",
      topK: 4,
      includeDebug: false,
    },
    null,
    2,
  ),
  usage_event: JSON.stringify(
    {
      operation: "workflow.automation.executed",
      units: 1,
      metadata: {
        source: "workflow-lab",
      },
    },
    null,
    2,
  ),
};

export function WorkflowLab(props: WorkflowLabProps) {
  const [workflows, setWorkflows] = useState<WorkflowDefinition[]>([]);
  const [selectedWorkflowId, setSelectedWorkflowId] = useState("");
  const [workflowRuns, setWorkflowRuns] = useState<WorkflowRunRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [triggering, setTriggering] = useState(false);

  const [name, setName] = useState("Summarize New Uploads");
  const [description, setDescription] = useState("Auto-summarize newly indexed files.");
  const [status, setStatus] = useState<WorkflowStatus>("active");
  const [triggerType, setTriggerType] = useState<WorkflowTriggerType>("event");
  const [eventName, setEventName] = useState("document.upload.accepted");
  const [conditionField, setConditionField] = useState("fileName");
  const [conditionOperator, setConditionOperator] = useState<WorkflowConditionOperator>("contains");
  const [conditionValue, setConditionValue] = useState(".pdf");
  const [actionName, setActionName] = useState("Generate Summary");
  const [actionType, setActionType] = useState<WorkflowActionType>("rag_query");
  const [actionConfig, setActionConfig] = useState(DEFAULT_ACTION_CONFIG.rag_query);
  const [continueOnError, setContinueOnError] = useState(false);
  const [retryMaxAttempts, setRetryMaxAttempts] = useState(3);
  const [retryInitialDelay, setRetryInitialDelay] = useState(5);
  const [retryBackoff, setRetryBackoff] = useState(2);
  const [manualPayloadJson, setManualPayloadJson] = useState("{}");

  const selectedWorkflow = useMemo(
    () => workflows.find((workflow) => workflow.id === selectedWorkflowId) ?? null,
    [selectedWorkflowId, workflows],
  );

  useEffect(() => {
    if (!props.organizationId) {
      setWorkflows([]);
      setSelectedWorkflowId("");
      setWorkflowRuns([]);
      return;
    }
    void refreshWorkflows();
  }, [props.organizationId]);

  useEffect(() => {
    setActionConfig(DEFAULT_ACTION_CONFIG[actionType]);
  }, [actionType]);

  async function refreshWorkflows(): Promise<void> {
    if (!props.organizationId) {
      return;
    }
    setLoading(true);
    try {
      const response = await props.api.listWorkflows(props.organizationId);
      setWorkflows(response);
      if (response.length === 0) {
        setSelectedWorkflowId("");
        setWorkflowRuns([]);
      } else if (!response.some((workflow) => workflow.id === selectedWorkflowId)) {
        setSelectedWorkflowId(response[0].id);
      }
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to load workflows.",
      );
    } finally {
      setLoading(false);
    }
  }

  async function loadRuns(workflowId: string): Promise<void> {
    if (!props.organizationId || !workflowId) {
      return;
    }
    try {
      const response = await props.api.listWorkflowRuns(props.organizationId, workflowId);
      setSelectedWorkflowId(workflowId);
      setWorkflowRuns(response);
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to load workflow runs.",
      );
    }
  }

  async function submitWorkflow(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!props.organizationId || creating) {
      return;
    }
    setCreating(true);
    try {
      const parsedActionConfig = JSON.parse(actionConfig) as Record<string, unknown>;
      const conditions =
        conditionField.trim().length > 0
          ? [
              {
                field: conditionField.trim(),
                operator: conditionOperator,
                value:
                  conditionOperator === "exists"
                    ? undefined
                    : coerceConditionValue(conditionValue),
              },
            ]
          : [];

      const payload: CreateWorkflowRequest = {
        name: name.trim(),
        description: description.trim() || undefined,
        status,
        trigger:
          triggerType === "event"
            ? { type: "event", eventName: eventName.trim() }
            : { type: "manual" },
        conditions,
        actions: [
          {
            name: actionName.trim(),
            type: actionType,
            config: parsedActionConfig,
            continueOnError,
          },
        ],
        retryPolicy: {
          maxAttempts: retryMaxAttempts,
          initialDelaySeconds: retryInitialDelay,
          backoffMultiplier: retryBackoff,
        },
      };

      await props.api.createWorkflow(props.organizationId, payload);
      props.onMessage("success", "Workflow created.");
      await refreshWorkflows();
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to create workflow.",
      );
    } finally {
      setCreating(false);
    }
  }

  async function triggerWorkflow(workflowId: string): Promise<void> {
    if (!props.organizationId || !workflowId || triggering) {
      return;
    }
    setTriggering(true);
    try {
      const payload = JSON.parse(manualPayloadJson) as Record<string, unknown>;
      await props.api.triggerWorkflow(props.organizationId, workflowId, { payload });
      props.onMessage("success", "Workflow trigger queued.");
      await loadRuns(workflowId);
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to trigger workflow.",
      );
    } finally {
      setTriggering(false);
    }
  }

  async function toggleStatus(workflow: WorkflowDefinition): Promise<void> {
    if (!props.organizationId) {
      return;
    }
    const nextStatus: WorkflowStatus = workflow.status === "active" ? "paused" : "active";
    try {
      await props.api.updateWorkflow(props.organizationId, workflow.id, { status: nextStatus });
      props.onMessage("info", `Workflow ${workflow.name} is now ${nextStatus}.`);
      await refreshWorkflows();
      if (selectedWorkflowId === workflow.id) {
        await loadRuns(workflow.id);
      }
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to update workflow.",
      );
    }
  }

  if (!props.organizationId) {
    return (
      <section className="card">
        <header className="card-header">
          <p className="eyebrow">Workflow Engine</p>
          <h2>Select an organization to manage automations</h2>
        </header>
      </section>
    );
  }

  return (
    <div className="grid-two">
      <section className="card">
        <header className="card-header">
          <p className="eyebrow">Designer</p>
          <h2>Create IF-THEN workflow</h2>
        </header>
        <form className="stack-small" onSubmit={submitWorkflow}>
          <label className="field">
            <span>Name</span>
            <input value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label className="field">
            <span>Description</span>
            <input
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Optional"
            />
          </label>
          <div className="inline-fields">
            <label className="field">
              <span>Status</span>
              <select
                value={status}
                onChange={(event) => setStatus(event.target.value as WorkflowStatus)}
              >
                {WORKFLOW_STATUS_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Trigger type</span>
              <select
                value={triggerType}
                onChange={(event) => setTriggerType(event.target.value as WorkflowTriggerType)}
              >
                {WORKFLOW_TRIGGER_TYPES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {triggerType === "event" && (
            <label className="field">
              <span>Event name</span>
              <input
                value={eventName}
                onChange={(event) => setEventName(event.target.value)}
                placeholder="document.upload.accepted"
                required
              />
            </label>
          )}
          <div className="inline-fields">
            <label className="field">
              <span>Condition field</span>
              <input
                value={conditionField}
                onChange={(event) => setConditionField(event.target.value)}
                placeholder="fileName"
              />
            </label>
            <label className="field">
              <span>Operator</span>
              <select
                value={conditionOperator}
                onChange={(event) =>
                  setConditionOperator(event.target.value as WorkflowConditionOperator)
                }
              >
                {WORKFLOW_CONDITION_OPERATORS.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {conditionOperator !== "exists" && (
            <label className="field">
              <span>Condition value</span>
              <input
                value={conditionValue}
                onChange={(event) => setConditionValue(event.target.value)}
                placeholder=".pdf"
              />
            </label>
          )}
          <div className="inline-fields">
            <label className="field">
              <span>Action name</span>
              <input
                value={actionName}
                onChange={(event) => setActionName(event.target.value)}
                required
              />
            </label>
            <label className="field">
              <span>Action type</span>
              <select
                value={actionType}
                onChange={(event) => setActionType(event.target.value as WorkflowActionType)}
              >
                {WORKFLOW_ACTION_TYPES.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <label className="field">
            <span>Action config JSON</span>
            <textarea
              value={actionConfig}
              onChange={(event) => setActionConfig(event.target.value)}
              rows={8}
            />
          </label>
          <label className="field checkbox">
            <input
              type="checkbox"
              checked={continueOnError}
              onChange={(event) => setContinueOnError(event.target.checked)}
            />
            <span>Continue on action error</span>
          </label>
          <div className="inline-fields">
            <label className="field">
              <span>Max attempts</span>
              <input
                type="number"
                min={1}
                value={retryMaxAttempts}
                onChange={(event) => setRetryMaxAttempts(Number(event.target.value) || 1)}
              />
            </label>
            <label className="field">
              <span>Initial delay (sec)</span>
              <input
                type="number"
                min={1}
                value={retryInitialDelay}
                onChange={(event) => setRetryInitialDelay(Number(event.target.value) || 1)}
              />
            </label>
            <label className="field">
              <span>Backoff</span>
              <input
                type="number"
                min={1}
                step={0.1}
                value={retryBackoff}
                onChange={(event) => setRetryBackoff(Number(event.target.value) || 1)}
              />
            </label>
          </div>
          <button className="button primary" disabled={creating} type="submit">
            {creating ? "Saving..." : "Create workflow"}
          </button>
        </form>
      </section>

      <section className="card">
        <header className="card-header">
          <p className="eyebrow">Runtime</p>
          <h2>Workflow inventory and runs</h2>
        </header>
        <div className="stack-small">
          <button className="button ghost" onClick={() => void refreshWorkflows()} type="button">
            {loading ? "Refreshing..." : "Refresh workflows"}
          </button>
          <label className="field">
            <span>Manual trigger payload JSON</span>
            <textarea
              rows={4}
              value={manualPayloadJson}
              onChange={(event) => setManualPayloadJson(event.target.value)}
            />
          </label>
          {workflows.length === 0 && <p className="muted small">No workflows yet.</p>}
          {workflows.map((workflow) => (
            <article className="status-row" key={workflow.id}>
              <div>
                <p className="strong">{workflow.name}</p>
                <p className="muted small">
                  {workflow.status} | trigger: {workflow.trigger.type}
                  {workflow.trigger.eventName ? ` (${workflow.trigger.eventName})` : ""}
                </p>
              </div>
              <div className="button-row">
                <button
                  className="link-button"
                  type="button"
                  onClick={() => void triggerWorkflow(workflow.id)}
                  disabled={triggering || workflow.status !== "active"}
                >
                  trigger
                </button>
                <button
                  className="link-button"
                  type="button"
                  onClick={() => void loadRuns(workflow.id)}
                >
                  runs
                </button>
                <button
                  className="link-button"
                  type="button"
                  onClick={() => void toggleStatus(workflow)}
                >
                  {workflow.status === "active" ? "pause" : "activate"}
                </button>
              </div>
            </article>
          ))}
          {selectedWorkflow && (
            <div className="top-divider stack-small">
              <p className="muted">Runs for {selectedWorkflow.name}</p>
              {workflowRuns.length === 0 && (
                <p className="muted small">No runs found for this workflow.</p>
              )}
              {workflowRuns.map((run) => (
                <article className="run-row" key={run.id}>
                  <p className="strong">
                    {run.status} | attempt {run.attempt}/{run.maxAttempts}
                  </p>
                  <p className="muted small">
                    created: {formatTimestamp(run.createdAt)} | completed:{" "}
                    {formatTimestamp(run.completedAt)}
                  </p>
                  {run.errorMessage && <p className="small error-text">{run.errorMessage}</p>}
                </article>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
