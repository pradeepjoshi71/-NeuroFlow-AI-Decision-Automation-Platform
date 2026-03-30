# Keycloak Authentication Architecture

This document describes the production auth path after integrating Keycloak into NeuroFlow.

## Components

- `api-gateway` (public edge)
- `identity-service` (auth orchestration + token introspection)
- `tenant-service` (organization membership and API key authority)
- `Keycloak` (OIDC/OAuth2 identity provider)

## Request Flow

1. Client starts SSO with `GET /v1/auth/sso/login` on gateway.
2. Gateway proxies to identity-service, which returns a Keycloak authorization URL.
3. Client authenticates with Keycloak and receives an authorization code.
4. Client exchanges code through `POST /v1/auth/oauth/token` on gateway.
5. Gateway proxies token exchange to identity-service, which calls Keycloak token endpoint.
6. Client sends bearer token to gateway for normal NeuroFlow API operations.
7. Gateway calls `POST /v1/internal/introspect-access-token` on identity-service.
8. Identity-service validates token against Keycloak JWKS/issuer/audience and returns principal claims.
9. Gateway enforces organization authorization through tenant-service membership checks.

## Multi-Tenant Isolation

Isolation uses layered enforcement:

- Token layer: identity-service can extract tenant/org claim from Keycloak token when present.
- Gateway layer: token tenant claim must match requested organization when claim exists.
- Membership layer: tenant-service validates the user has membership in requested organization.

This design prevents cross-organization access even when requests are replayed with valid tokens.

## API Key Management

API keys remain organization-scoped credentials managed by tenant-service:

- `POST /v1/organizations/:organizationId/api-keys` (issue)
- `GET /v1/organizations/:organizationId/api-keys` (list)
- `DELETE /v1/organizations/:organizationId/api-keys/:apiKeyId` (revoke)
- `POST /v1/internal/introspect-api-key` (internal validation)

Gateway supports both bearer user tokens and API key auth while applying the same org boundary rules.

## Reliability and Operations

- Gateway and identity-service communicate with signed internal calls via `x-internal-token`.
- Identity supports dual mode (`local` or `keycloak`) for phased migration.
- Local Docker includes a Keycloak dev server with an importable NeuroFlow realm for repeatable E2E testing.
