# Identity Service

Fastify control-plane service for user authentication and token introspection.

Supports two auth modes:

- `local`: built-in user/password auth with signed JWT access tokens
- `keycloak`: OIDC/OAuth2 flows backed by Keycloak (SSO + token exchange)

## Endpoints

- `GET /healthz`
- `POST /v1/auth/register`
- `POST /v1/auth/login`
- `GET /v1/auth/sso/login`
- `POST /v1/auth/oauth/token`
- `GET /v1/auth/me`
- `POST /v1/internal/introspect-access-token` (requires `x-internal-token`)
