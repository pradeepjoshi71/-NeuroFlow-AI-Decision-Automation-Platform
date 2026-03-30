# NeuroFlow STEP 4: Workflow Engine

STEP 4 adds workflow orchestration to the NeuroFlow control plane.

## Implemented Capabilities

- tenant-scoped workflow definitions
- event-triggered and manual workflow execution
- IF-THEN style condition evaluation
- durable long-running workflow execution with Temporal
- retry with exponential backoff and persisted attempts
- failure recovery across worker restarts
- compensation workflows for rollback handlers
- run history and action results

## Services Added or Updated

### Workflow Service

- stores workflow definitions and workflow runs in SQLite for local development
- receives internal platform events
- matches active workflows by event name
- evaluates conditions against event payloads
- enqueues runs for asynchronous execution
- dispatches claimed runs into Temporal workflow executions
- runs Temporal worker in-process (configurable) to execute activities

## Execution Engines

- `local`: legacy in-process polling execution
- `temporal`: durable execution engine for production reliability

### API Gateway

- exposes workflow CRUD and manual trigger endpoints
- emits platform events from core product flows
- protects workflow management with organization-aware authorization

## Supported Trigger Types

- `event`
- `manual`

## Supported Condition Operators

- `equals`
- `contains`
- `exists`
- `gt`
- `lt`

## Supported Action Types

### `webhook`

- calls an external HTTP endpoint
- supports templated config values using `{{payload.field}}`

### `rag_query`

- executes a grounded query against the tenant RAG service
- supports templated `questionTemplate`

### `usage_event`

- writes a usage event into the usage service
- useful for internal automation accounting and audit-style tracking

## Compensation Actions

Each action can define a rollback handler in `action.config.compensation`:

- `type`: optional, defaults to parent action type
- `name`: optional label for run history
- `config`: action config for rollback call
- `continueOnError`: optional, defaults to `true`

When a non-`continueOnError` action fails, compensations are executed in reverse order for prior successful actions.

## Platform Events Emitted by Gateway

- `organization.created`
- `team.created`
- `membership.upserted`
- `api_key.created`
- `document.upload.accepted`
- `rag.query.completed`

## Main Gateway Workflow Routes

- `GET /v1/organizations/:organizationId/workflows`
- `POST /v1/organizations/:organizationId/workflows`
- `GET /v1/organizations/:organizationId/workflows/:workflowId`
- `PATCH /v1/organizations/:organizationId/workflows/:workflowId`
- `GET /v1/organizations/:organizationId/workflows/:workflowId/runs`
- `POST /v1/organizations/:organizationId/workflows/:workflowId/trigger`

## Internal Workflow Service Route

- `POST /v1/internal/events`

## Example Workflow

```json
{
  "name": "Summarize New Uploads",
  "trigger": {
    "type": "event",
    "eventName": "document.upload.accepted"
  },
  "conditions": [
    {
      "field": "fileName",
      "operator": "contains",
      "value": ".pdf"
    }
  ],
  "actions": [
    {
      "name": "Ask RAG For Summary",
      "type": "rag_query",
      "config": {
        "questionTemplate": "Summarize the newly uploaded file {{payload.fileName}}",
        "compensation": {
          "name": "Clear Summary Cache",
          "type": "webhook",
          "config": {
            "url": "https://example.com/hooks/clear-summary-cache",
            "body": {
              "fileName": "{{payload.fileName}}"
            }
          }
        }
      }
    },
    {
      "name": "Notify Webhook",
      "type": "webhook",
      "config": {
        "url": "https://example.com/hooks/neuroflow",
        "body": {
          "message": "Summary completed for {{payload.fileName}}"
        }
      }
    }
  ],
  "retryPolicy": {
    "maxAttempts": 3,
    "initialDelaySeconds": 5,
    "backoffMultiplier": 2
  }
}
```

## Local Run

Install dependencies once:

```bash
npm install
```

Run the Node control-plane services:

```bash
npm run dev:identity
```

```bash
npm run dev:tenant
```

```bash
npm run dev:usage
```

```bash
npm run dev:workflow
```

```bash
npm run dev:gateway
```

Run the STEP 2 Python services in parallel for `rag_query` and upload-driven events.

For durable mode, run Temporal and enable:

```bash
NEUROFLOW_WORKFLOW_EXECUTION_ENGINE=temporal
NEUROFLOW_TEMPORAL_ADDRESS=localhost:7233
NEUROFLOW_TEMPORAL_TASK_QUEUE=neuroflow-workflows
```

## Verification

- `npm run build`

## Current Tradeoffs

- local engine remains available for lightweight development
- Temporal deployment and observability should be managed as first-class infrastructure in production
- schedule-based workflows are still deferred; focus remains on event/manual triggers plus durable execution
