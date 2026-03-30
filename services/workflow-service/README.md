# Workflow Service

Internal Fastify service for workflow definitions, event dispatch, durable execution, retries, and run history.

## Notes

- all HTTP endpoints require `x-internal-token`
- a background worker loop claims queued runs and dispatches execution
- Kafka consumer subscribes to:
  - `neuroflow.workflow.trigger.v1`
  - `neuroflow.ai.pipeline.v1`
- execution engine is configurable:
  - `local`: in-process polling executor (legacy path)
  - `temporal`: durable Temporal workflows with retry and compensation

## Temporal Features

- long-running workflow execution using Temporal task queue
- workflow-level retry orchestration with exponential backoff
- failure recovery across worker restarts and process crashes
- compensation actions (rollback handlers) executed in reverse order on failure

Compensation is configured per action using `action.config.compensation`, for example:

```json
{
  "name": "Reserve Credit",
  "type": "webhook",
  "config": {
    "url": "https://example.com/reserve",
    "compensation": {
      "name": "Release Credit",
      "type": "webhook",
      "config": {
        "url": "https://example.com/release"
      }
    }
  }
}
```
