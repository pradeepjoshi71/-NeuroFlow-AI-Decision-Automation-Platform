# NeuroFlow STEP 3: Backend Services

STEP 3 adds the Node.js backend control plane around the existing RAG pipeline.

## Implemented Services

### API Gateway

- external edge entrypoint for auth, organizations, usage, upload, and query flows
- validates bearer tokens through identity-service introspection (local JWT or Keycloak-issued OIDC tokens)
- validates tenant-scoped API keys through the tenant service
- proxies upload and query requests into the Python ingestion and RAG services
- emits usage events after upload and query operations

### Identity Service

- local auth mode: user registration/login with `scrypt` password hashing and JWT issuance
- Keycloak auth mode: OIDC SSO login URL generation and OAuth2 token exchange
- internal bearer token introspection endpoint for gateway auth enforcement

### Tenant Service

- organizations
- teams
- memberships and roles
- API key issuance, listing, revocation, and introspection

### Usage Service

- event ingestion
- usage summary aggregation by service and operation

## Local Persistence Strategy

- Node control-plane services use local SQLite via Node `node:sqlite`
- Python AI services continue using local SQLite and filesystem storage from STEP 2
- this keeps the stack runnable before PostgreSQL, Redis, and Kafka are introduced in later steps

## Auth Model

### External

- user auth: `Authorization: Bearer <access_token>` (local JWT or Keycloak OIDC token)
- service/API auth: `x-api-key: <key>` or bearer token containing an API key value

### Internal

- gateway to tenant/usage services uses `x-internal-token`
- tenant and usage services reject non-health requests without the correct internal token

## Main External Gateway Routes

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
- `POST /v1/organizations/:organizationId/documents/upload`
- `GET /v1/organizations/:organizationId/documents/:documentId`
- `POST /v1/organizations/:organizationId/query`

## Workspace Layout Added

- `package.json`
- `tsconfig.base.json`
- `libs/contracts/node/`
- `libs/observability/node/`
- `services/api-gateway/`
- `services/identity-service/`
- `services/tenant-service/`
- `services/usage-service/`

## Local Run

Install dependencies once from repo root:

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
npm run dev:gateway
```

Run the Python AI services from STEP 2 in parallel:

```bash
cd services/rag-service
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8082
```

```bash
cd services/ingestion-service
python -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8081
```

## Verification

- `npm install`
- `npm run build`
- `python3 -m compileall libs/contracts/python/neuroflow_contracts services/ingestion-service/app services/rag-service/app`

## Current Tradeoffs

- local SQLite uses Node's experimental `node:sqlite` API for fast local setup
- tenant and usage services are internal-only behind a shared internal token
- PostgreSQL, Redis, Kafka, and managed secrets remain future-step upgrades rather than part of STEP 3
