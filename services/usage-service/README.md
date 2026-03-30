# Usage Service

Internal Fastify service for usage event recording and organization usage summaries.

## Event Consumers (Kafka)

- `neuroflow.analytics.stream.v1` -> usage meter store
- `neuroflow.audit.log.v1` -> audit log store

## Internal Endpoints

- `POST /v1/internal/events`
- `GET /v1/organizations/:organizationId/usage/summary`
- `GET /v1/organizations/:organizationId/audit/logs`
