import { NeuroflowApiClient } from "../lib/api";
import type { CreateWorkflowRequest } from "../types/domain";

type BannerTone = "success" | "error" | "info";

interface AgentForgeProps {
  api: NeuroflowApiClient;
  organizationId: string;
  onMessage: (tone: BannerTone, message: string) => void;
  onTemplateInstalled: () => void;
}

interface AgentTemplate {
  id: string;
  name: string;
  domain: string;
  description: string;
  workflow: CreateWorkflowRequest;
}

const AGENT_TEMPLATES: AgentTemplate[] = [
  {
    id: "agent-support-concierge",
    name: "Support Concierge",
    domain: "Customer Support",
    description:
      "Watches query traffic for support intents and records automation usage for triage analytics.",
    workflow: {
      name: "Agent - Support Concierge",
      description: "Identify support questions and log autonomous support assistant activity.",
      trigger: {
        type: "event",
        eventName: "rag.query.completed",
      },
      conditions: [
        {
          field: "request.question",
          operator: "contains",
          value: "support",
        },
      ],
      actions: [
        {
          name: "Support signal event",
          type: "usage_event",
          config: {
            operation: "agent.support.concierge.triggered",
            units: 1,
            metadata: {
              question: "{{payload.request.question}}",
            },
          },
        },
      ],
      retryPolicy: {
        maxAttempts: 3,
        initialDelaySeconds: 5,
        backoffMultiplier: 2,
      },
    },
  },
  {
    id: "agent-fraud-sentinel",
    name: "Fraud Sentinel",
    domain: "Fraud Detection",
    description:
      "Detects high-risk refund language from AI queries and logs fraud-centric alerts through usage events.",
    workflow: {
      name: "Agent - Fraud Sentinel",
      description: "Flag suspicious refund-oriented prompts and emit accounting events.",
      trigger: {
        type: "event",
        eventName: "rag.query.completed",
      },
      conditions: [
        {
          field: "request.question",
          operator: "contains",
          value: "refund",
        },
      ],
      actions: [
        {
          name: "Fraud usage marker",
          type: "usage_event",
          config: {
            operation: "agent.fraud.sentinel.triggered",
            units: 2,
            metadata: {
              question: "{{payload.request.question}}",
            },
          },
        },
      ],
      retryPolicy: {
        maxAttempts: 4,
        initialDelaySeconds: 5,
        backoffMultiplier: 2,
      },
    },
  },
  {
    id: "agent-compensation-guardian",
    name: "Compensation Guardian",
    domain: "Reliability",
    description:
      "Demonstrates rollback-capable automation with compensation handlers for external side effects.",
    workflow: {
      name: "Agent - Compensation Guardian",
      description:
        "Create a reservation side effect, then roll it back automatically if the downstream step fails.",
      trigger: {
        type: "manual",
      },
      conditions: [],
      actions: [
        {
          name: "Reserve downstream resource",
          type: "webhook",
          config: {
            url: "https://example.com/hooks/resource/reserve",
            method: "POST",
            body: {
              workflowId: "{{workflow.id}}",
              runId: "{{run.id}}",
              tenantId: "{{workflow.organizationId}}",
              reference: "{{payload.referenceId}}",
            },
            compensation: {
              name: "Release downstream resource",
              type: "webhook",
              config: {
                url: "https://example.com/hooks/resource/release",
                method: "POST",
                body: {
                  workflowId: "{{workflow.id}}",
                  runId: "{{run.id}}",
                  tenantId: "{{workflow.organizationId}}",
                  reference: "{{payload.referenceId}}",
                },
              },
            },
          },
        },
        {
          name: "Finalization callback",
          type: "webhook",
          config: {
            url: "https://example.com/hooks/resource/finalize",
            method: "POST",
            body: {
              workflowId: "{{workflow.id}}",
              runId: "{{run.id}}",
              tenantId: "{{workflow.organizationId}}",
              reference: "{{payload.referenceId}}",
            },
          },
        },
      ],
      retryPolicy: {
        maxAttempts: 3,
        initialDelaySeconds: 5,
        backoffMultiplier: 2,
      },
    },
  },
  {
    id: "agent-upload-briefing",
    name: "Upload Briefing Agent",
    domain: "Operations",
    description:
      "When a document is uploaded, asks the RAG service for a concise briefing and logs automation usage.",
    workflow: {
      name: "Agent - Upload Briefing",
      description: "Autonomous summary generation for newly uploaded files.",
      trigger: {
        type: "event",
        eventName: "document.upload.accepted",
      },
      conditions: [
        {
          field: "fileName",
          operator: "contains",
          value: ".",
        },
      ],
      actions: [
        {
          name: "Generate briefing",
          type: "rag_query",
          config: {
            questionTemplate: "Summarize key points in the file {{payload.fileName}}.",
            topK: 5,
            includeDebug: false,
          },
        },
        {
          name: "Automation usage marker",
          type: "usage_event",
          config: {
            operation: "agent.upload.briefing.executed",
            units: 1,
          },
        },
      ],
      retryPolicy: {
        maxAttempts: 3,
        initialDelaySeconds: 5,
        backoffMultiplier: 2,
      },
    },
  },
];

export function AgentForge(props: AgentForgeProps) {
  async function installTemplate(template: AgentTemplate): Promise<void> {
    if (!props.organizationId) {
      return;
    }
    try {
      await props.api.createWorkflow(props.organizationId, template.workflow);
      props.onMessage("success", `${template.name} installed as a workflow.`);
      props.onTemplateInstalled();
    } catch (error) {
      props.onMessage(
        "error",
        error instanceof Error ? error.message : "Unable to install agent template.",
      );
    }
  }

  if (!props.organizationId) {
    return (
      <section className="card">
        <header className="card-header">
          <p className="eyebrow">AI Agents</p>
          <h2>Select an organization to install autonomous agent templates</h2>
        </header>
      </section>
    );
  }

  return (
    <div className="grid-two">
      {AGENT_TEMPLATES.map((template) => (
        <section className="card" key={template.id}>
          <header className="card-header">
            <p className="eyebrow">{template.domain}</p>
            <h2>{template.name}</h2>
          </header>
          <p>{template.description}</p>
          <div className="chip-row top-divider">
            <span className="chip">Trigger: {template.workflow.trigger.eventName}</span>
            <span className="chip">Actions: {template.workflow.actions.length}</span>
          </div>
          <button
            className="button primary top-divider"
            onClick={() => void installTemplate(template)}
            type="button"
          >
            Install template
          </button>
        </section>
      ))}
    </div>
  );
}
