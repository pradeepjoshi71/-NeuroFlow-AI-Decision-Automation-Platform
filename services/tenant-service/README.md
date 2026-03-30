# Tenant Service

Internal Fastify service for organizations, teams, memberships, and API keys.

## Notes

- all non-health endpoints require `x-internal-token`
- gateway supplies `x-user-id` for user-scoped operations
- API key management endpoints:
- `POST /v1/organizations/:organizationId/api-keys`
- `GET /v1/organizations/:organizationId/api-keys`
- `DELETE /v1/organizations/:organizationId/api-keys/:apiKeyId`
- internal authz/introspection endpoints:
- `POST /v1/internal/authorize-user`
- `POST /v1/internal/introspect-api-key`
