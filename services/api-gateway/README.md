# API Gateway

Fastify edge service for NeuroFlow backend control-plane and RAG routing.

## Event Producers (Kafka)

- `neuroflow.ai.pipeline.v1`
- `neuroflow.workflow.trigger.v1`
- `neuroflow.analytics.stream.v1`
- `neuroflow.audit.log.v1`

## External Endpoints

- `POST /v1/auth/register`
- `POST /v1/auth/login`
- `GET /v1/auth/sso/login`
- `POST /v1/auth/oauth/token`
- `GET /v1/auth/me`
- `GET /v1/organizations`
- `POST /v1/organizations`
- `GET /v1/organizations/:organizationId`
- `POST /v1/organizations/:organizationId/teams`
- `GET /v1/organizations/:organizationId/teams`
- `POST /v1/organizations/:organizationId/memberships`
- `GET /v1/organizations/:organizationId/memberships`
- `POST /v1/organizations/:organizationId/api-keys`
- `GET /v1/organizations/:organizationId/api-keys`
- `DELETE /v1/organizations/:organizationId/api-keys/:apiKeyId`
- `GET /v1/organizations/:organizationId/usage/summary`
- `GET /v1/organizations/:organizationId/workflows`
- `POST /v1/organizations/:organizationId/workflows`
- `GET /v1/organizations/:organizationId/workflows/:workflowId`
- `PATCH /v1/organizations/:organizationId/workflows/:workflowId`
- `GET /v1/organizations/:organizationId/workflows/:workflowId/runs`
- `POST /v1/organizations/:organizationId/workflows/:workflowId/trigger`
- `POST /v1/organizations/:organizationId/documents/upload`
- `GET /v1/organizations/:organizationId/documents/:documentId`
- `POST /v1/organizations/:organizationId/query`

## Auth Integration Notes

- bearer tokens are validated through `identity-service` introspection
- tenant access is enforced via membership checks in `tenant-service`
- API keys are tenant-scoped and validated with tenant introspection
