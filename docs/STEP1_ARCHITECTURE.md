# NeuroFlow STEP 1: Production Architecture and System Design

## 1. Scope

This document defines the production-grade architecture for NeuroFlow and is limited to STEP 1.
It covers:

- System decomposition
- Multi-tenant SaaS design
- Data and event architecture
- Runtime deployment topology
- Security, observability, and reliability baselines
- Monorepo and module boundaries

It does not implement business logic yet (covered from STEP 2 onward).

## 2. Product Capabilities Mapped to Architecture

1. AI Assistant (RAG)
- File ingest for PDF/CSV/logs
- Chunking and embedding generation
- Vector retrieval and grounded LLM answers

2. Workflow Engine
- IF-THEN rules
- Event triggers
- Background execution and retries

3. Analytics
- AI-assisted structured querying
- Scheduled and on-demand reports
- Dashboard insights

4. AI Agents
- Autonomous task orchestration
- Fraud detection, alerting, support assistants

5. SaaS Foundations
- Multi-tenant organizations and teams
- API keys and RBAC
- Usage metering and billing hooks

## 3. Architecture Principles

- Domain-oriented microservices with clear ownership boundaries
- API-first interfaces with versioned contracts
- Event-driven asynchronous workflows via Kafka
- Stateless compute services, externalized state
- Tenant isolation by design (logical isolation first, upgrade path to physical isolation)
- Production observability: logs, metrics, traces, audit trails
- Secure by default: encryption, least privilege, scoped credentials, and policy-based access

## 4. High-Level System Context

```mermaid
flowchart LR
    U[End User / API Client] --> WEB[Web App / Admin App]
    WEB --> GW[API Gateway]

    GW --> ID[Identity Service]
    GW --> TEN[Tenant Service]
    GW --> ING[Ingestion Service]
    GW --> RAG[RAG Service]
    GW --> WF[Workflow Service]
    GW --> ANA[Analytics Service]
    GW --> AGT[Agent Service]
    GW --> USE[Usage Service]
    GW --> BILL[Billing Service]

    ING --> OBJ[(Object Storage)]
    ING --> KAFKA[(Kafka)]
    ING --> PG[(PostgreSQL)]

    RAG --> VDB[(Vector DB: Pinecone/FAISS)]
    RAG --> OPENAI[OpenAI API]
    RAG --> REDIS[(Redis)]
    RAG --> PG

    WF --> KAFKA
    WF --> REDIS
    WF --> PG

    ANA --> PG
    ANA --> OPENAI

    AGT --> OPENAI
    AGT --> KAFKA
    AGT --> PG

    USE --> PG
    BILL --> PG
```

## 5. Service Decomposition

| Service | Primary Responsibility | Suggested Stack | Data Ownership |
|---|---|---|---|
| API Gateway | AuthN/AuthZ enforcement, routing, rate limits, request shaping | Node.js (Fastify/NestJS) | None (edge only) |
| Identity Service | Users, auth providers, sessions, RBAC roles | Node.js | `identity_*` tables |
| Tenant Service | Organizations, teams, memberships, tenant settings | Node.js | `tenant_*` tables |
| Ingestion Service | Uploads, parsing, normalization, chunk generation | Python FastAPI | `ingestion_*`, metadata |
| RAG Service | Embeddings, vector indexing, retrieval, answer generation | Python FastAPI + LangChain | `rag_*`, vector metadata |
| Workflow Service | Rules, triggers, run orchestration, retries, scheduling | Node.js | `workflow_*`, `job_*` |
| Analytics Service | AI-to-SQL, query execution, report generation | Python FastAPI | `analytics_*`, report configs |
| Agent Service | Agent orchestration, tool calling, safety policies | Python FastAPI | `agent_*`, task state |
| Usage Service | Token/service usage metering and quotas | Node.js | `usage_*` |
| Billing Service | Plans, billing events, invoice sync hooks | Node.js | `billing_*` |
| Notification Service | Email/webhook/slack alerts and digesting | Node.js | `notification_*` |

## 6. Core Runtime Flows

### 6.1 Document Upload and Indexing (RAG Ingest)

```mermaid
sequenceDiagram
    participant C as Client
    participant GW as API Gateway
    participant ING as Ingestion Service
    participant OBJ as Object Storage
    participant K as Kafka
    participant RAG as RAG Service
    participant VDB as Vector DB
    participant PG as PostgreSQL

    C->>GW: Upload file + tenant context
    GW->>ING: Forward authorized request
    ING->>OBJ: Store raw file
    ING->>PG: Persist document metadata
    ING->>K: Publish file.uploaded event
    RAG->>K: Consume file.uploaded
    RAG->>RAG: Parse/chunk/embed
    RAG->>VDB: Upsert vectors
    RAG->>PG: Mark index status + chunk references
```

### 6.2 Query Answering with Context

```mermaid
sequenceDiagram
    participant C as Client
    participant GW as API Gateway
    participant RAG as RAG Service
    participant VDB as Vector DB
    participant OAI as OpenAI
    participant PG as PostgreSQL
    participant USE as Usage Service

    C->>GW: Ask question
    GW->>RAG: tenant_id + query + filters
    RAG->>VDB: Similarity search
    VDB-->>RAG: Top-k chunks
    RAG->>OAI: Grounded prompt with context
    OAI-->>RAG: Answer
    RAG->>PG: Store conversation + citations
    RAG->>USE: Emit usage event
    RAG-->>C: Response + sources
```

### 6.3 Workflow Trigger and Execution

```mermaid
sequenceDiagram
    participant SRC as Source Event
    participant K as Kafka
    participant WF as Workflow Service
    participant JOB as Worker Pool
    participant NT as Notification Service

    SRC->>K: domain event
    WF->>K: consume event
    WF->>WF: evaluate IF conditions
    WF->>JOB: enqueue actions
    JOB->>JOB: execute with retries/backoff
    JOB->>NT: notify on success/failure
```

## 7. Multi-Tenant SaaS Model

### 7.1 Tenant Isolation Strategy

Phase A (default):
- Shared cluster, shared services
- Shared PostgreSQL with row-level isolation (`tenant_id` on every domain table)
- Per-tenant namespace keys for Redis and vector indexes

Phase B (premium/compliance tiers):
- Dedicated PostgreSQL cluster and vector index per tenant
- Optional dedicated Kubernetes namespace and workload isolation

### 7.2 Authorization Model

- JWT includes `tenant_id`, `user_id`, role claims
- API keys map to service accounts scoped by tenant and permissions
- RBAC levels: org admin, team admin, analyst, operator, viewer, service account
- Authorization checks at gateway and service layers (defense in depth)

## 8. Data Architecture

### 8.1 Primary Stores

- PostgreSQL: source of truth for transactional and relational state
- Redis: cache, rate limiting, idempotency keys, short-lived workflow state
- Vector DB:
  - Pinecone for production managed scale
  - FAISS for local/dev and offline experimentation
- Object Storage (S3-compatible): raw uploads, derived artifacts, report exports

### 8.2 Database Design Rules

- Every tenant-owned table has `tenant_id`, `created_at`, `updated_at`
- Soft delete for user content (`deleted_at`) to support restore/audit
- Append-only audit tables for security-sensitive state changes
- Partition high-volume tables (usage events, workflow runs, logs)

## 9. Event Architecture (Kafka)

### 9.1 Topic Families

- `ingestion.file.uploaded`
- `ingestion.file.parsed`
- `rag.document.indexed`
- `rag.query.executed`
- `workflow.trigger.received`
- `workflow.run.completed`
- `agent.task.created`
- `agent.task.completed`
- `usage.meter.recorded`
- `billing.usage.aggregated`
- `alert.raised`

### 9.2 Event Contract Rules

- Versioned schema (`event_version`)
- Required metadata: `event_id`, `tenant_id`, `trace_id`, `occurred_at`, `producer`
- Idempotent consumers using event IDs
- Dead-letter topics per critical consumer group

## 10. API and Contract Strategy

- External APIs: REST/JSON through API Gateway (`/v1/...`)
- Internal service communication:
  - Sync: REST or gRPC for low-latency calls
  - Async: Kafka for decoupled workflows
- Shared contract libraries in `libs/contracts` and event schemas in `libs/events`

## 11. Security Baseline

- TLS everywhere (edge and service-to-service)
- Secrets from vault provider/K8s secret manager, never hard-coded
- Encryption at rest for PostgreSQL, Redis, object storage, and vector store
- PII masking in logs and structured redaction middleware
- WAF + rate limiting at edge
- Audit trail for admin actions, API key actions, data exports, and agent execution

## 12. Observability and Reliability

- OpenTelemetry instrumentation across all services
- Metrics: Prometheus
- Logs: centralized structured logs (Loki/ELK)
- Tracing: Tempo/Jaeger
- Alerting: Alertmanager + on-call routing

### 12.1 Initial SLO Targets

- API availability: 99.9%
- P95 API latency (non-AI endpoints): < 300 ms
- P95 RAG response latency: < 6 seconds
- Workflow execution success rate: > 99.5%

### 12.2 Reliability Patterns

- Retry with exponential backoff + jitter
- Circuit breakers for external dependencies (OpenAI, Pinecone)
- Bulkheads for agent and analytics execution pools
- Graceful degradation when AI providers are rate-limited/unavailable

## 13. Deployment Topology (Kubernetes)

- Namespaces per environment: `neuroflow-dev`, `neuroflow-staging`, `neuroflow-prod`
- Stateless services deployed as Kubernetes Deployments with HPA
- Kafka, PostgreSQL, Redis via managed services where possible
- Ingress controller + API gateway for north-south traffic
- Service mesh optional for mTLS and traffic policy if scale/compliance requires it

## 14. CI/CD Blueprint

- Trunk-based development with protected main branch
- Pipeline stages:
  1. Lint + unit tests
  2. Contract/schema validation
  3. Build container images
  4. Security scan (SAST + dependency + image)
  5. Deploy to staging
  6. Integration and smoke tests
  7. Manual approval gate for production

## 15. Monorepo Folder Structure (Implemented)

```text
NeuroFlow_AI/
  apps/
    web/
    admin/
  services/
    api-gateway/
    identity-service/
    tenant-service/
    ingestion-service/
    rag-service/
    workflow-service/
    analytics-service/
    agent-service/
    usage-service/
    billing-service/
    notification-service/
  libs/
    contracts/
    events/
    sdk-node/
    sdk-python/
    observability/
  infra/
    docker/
    k8s/
      base/
      overlays/dev/
      overlays/staging/
      overlays/prod/
    helm/neuroflow/
    terraform/environments/dev/
    terraform/environments/staging/
    terraform/environments/prod/
  ops/
    runbooks/
    slos/
    incident-response/
  docs/
    STEP1_ARCHITECTURE.md
    adr/
    diagrams/
  scripts/
```

## 16. Architectural Decisions for STEP 1

1. Use hybrid polyglot services:
- Node.js for core API/control-plane services
- Python FastAPI for AI-heavy services

2. Use event-driven backbone with Kafka:
- Decouples ingestion, workflows, agents, and metering

3. Start with shared multi-tenant model + strict row-level isolation:
- Fast go-to-market with clean upgrade path to tenant-dedicated deployments

4. Choose Pinecone (prod) and FAISS (local/dev):
- Managed scale in production, cost-effective local testing

## 17. Exit Criteria for STEP 1

STEP 1 is complete when:

- Service boundaries and data ownership are defined
- Tenant isolation and security model are defined
- Data stores and event topics are specified
- Deployment and CI/CD topology are specified
- Repository skeleton matches architecture boundaries

All criteria above are satisfied in this document and folder layout.
