# Event-Driven Backbone (Kafka)

This document defines the NeuroFlow Kafka topology introduced for event-driven processing across AI, workflow, analytics, and audit planes.

## Topic Design

| Topic | Purpose | Key | Retention Recommendation |
| --- | --- | --- | --- |
| `neuroflow.ai.pipeline.v1` | AI pipeline domain events (`document.upload.accepted`, `rag.query.completed`) | `organizationId` | 7 days |
| `neuroflow.workflow.trigger.v1` | Workflow trigger events for automation matching | `organizationId` | 7 days |
| `neuroflow.analytics.stream.v1` | Usage/analytics stream for metering and reporting | `organizationId` | 30 days |
| `neuroflow.audit.log.v1` | Immutable audit/security events | `organizationId` (or `system`) | 90+ days |

## Event Envelope

All topics use a common JSON envelope from `@neuroflow/events`:

```json
{
  "eventId": "uuid",
  "eventType": "analytics.usage.recorded",
  "eventVersion": 1,
  "occurredAt": "2026-03-28T10:00:00.000Z",
  "producer": "neuroflow-api-gateway",
  "organizationId": "tenant-id-or-null",
  "traceId": "request-id",
  "payload": {}
}
```

## Producers

- `api-gateway` publishes:
  - AI pipeline events to `neuroflow.ai.pipeline.v1`
  - workflow trigger events to `neuroflow.workflow.trigger.v1`
  - analytics usage events to `neuroflow.analytics.stream.v1`
  - audit events to `neuroflow.audit.log.v1`

## Consumers

- `workflow-service` consumes:
  - `neuroflow.workflow.trigger.v1`
  - `neuroflow.ai.pipeline.v1`

  It converts envelopes into `WorkflowEventRequest` and calls runtime dispatch for matching workflows.

- `usage-service` consumes:
  - `neuroflow.analytics.stream.v1` -> persists usage records
  - `neuroflow.audit.log.v1` -> persists audit records

## Runtime Configuration

Common Kafka env vars:

- `NEUROFLOW_KAFKA_ENABLED=true|false`
- `NEUROFLOW_KAFKA_BROKERS=kafka:9092`
- `NEUROFLOW_KAFKA_CLIENT_ID=<service-name>`
- `NEUROFLOW_KAFKA_SSL=true|false`
- `NEUROFLOW_KAFKA_SASL_USERNAME` (optional)
- `NEUROFLOW_KAFKA_SASL_PASSWORD` (optional)

Consumer-specific group IDs:

- `NEUROFLOW_WORKFLOW_KAFKA_GROUP_ID`
- `NEUROFLOW_USAGE_KAFKA_GROUP_ID`

## Idempotency and Delivery Notes

- Consumer groups enforce at-least-once delivery semantics.
- Handlers are designed to tolerate duplicates (idempotent workflow matching and append-only audit/usage patterns).
- Keep partitioning by `organizationId` to preserve per-tenant ordering and improve scale-out.
