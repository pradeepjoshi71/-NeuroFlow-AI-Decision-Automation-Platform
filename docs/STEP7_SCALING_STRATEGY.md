# NeuroFlow STEP 7: Scaling Strategy

STEP 7 defines and implements the production scaling strategy for NeuroFlow.

## 1. Scaling Goals

- sustain growth across tenants without noisy-neighbor impact
- protect p95 latency for AI query and workflow operations
- scale cost with demand using autoscaling and right-sized resources
- support predictable failover and recovery under regional or component stress

## 2. Scaling Model by Domain

## 2.1 Edge and API Layer

- scale `api-gateway` horizontally with HPA on CPU and memory
- keep stateless edge; all session and tenant state remains externalized
- apply rate limits and request-size guards at gateway to preserve downstream capacity

## 2.2 AI Query Layer (RAG)

- scale `rag-service` horizontally for inference and retrieval throughput
- isolate vector storage by tenant namespace/index strategy
- tune query cost controls (`top_k`, debug usage) under high load
- route high-cost operations into asynchronous workflows where practical

## 2.3 Ingestion and Workflow Layer

- scale `ingestion-service` for burst uploads
- scale `workflow-service` to keep queue-to-start latency within SLO
- monitor retry amplification and cap max attempts during incident windows

## 2.4 Data and Event Layer

- move from SQLite phase storage to managed PostgreSQL/Redis/Kafka for sustained scale
- partition high-volume tables (`usage`, `workflow_runs`, audit/event data)
- use Redis for idempotency and hot-path cache
- tune Kafka partition count to match consumer group throughput requirements

## 3. Capacity Planning Baseline

Initial production baseline (subject to load-test calibration):

- API gateway: 4-12 replicas
- web app: 3-15 replicas
- RAG service: 2-8 replicas
- ingestion service: 2-10 replicas
- workflow service: 2-6 replicas

Cluster baseline recommendation:

- at least 16 vCPU and 48 GiB worker capacity
- cluster autoscaler enabled for node pools

## 4. Multi-Tenant Scaling Controls

- tenant-aware usage quotas and anomaly alerts
- API key scope controls and per-tenant operational visibility
- gradual migration path to premium tenant isolation tiers:
  - dedicated DB schema/cluster
  - dedicated vector index
  - dedicated namespace/workload class

## 5. Resilience and Availability Strategy

- PodDisruptionBudgets for gateway/web/rag/workflow
- ingress-based edge routing with TLS in production overlay
- HPA + node autoscaling to absorb spikes
- rollback-first incident response for failed scaling events

## 6. Validation and Load Testing

Implemented load-test assets:

- `ops/load-tests/k6/query-load.js`
- `ops/load-tests/k6/workflow-trigger-load.js`
- `ops/load-tests/k6/upload-spike.js`

Runbook and operations:

- `ops/runbooks/scaling-response.md`
- `.github/workflows/performance-smoke.yml`

## 7. Implemented STEP 7 Assets

- expanded production HPA policies:
  - `infra/k8s/overlays/prod/hpa.yaml`
- expanded disruption budgets:
  - `infra/k8s/overlays/prod/pdb.yaml`
- production scaling profile:
  - `infra/k8s/overlays/prod/scaling-profile.md`
- scaling runbook:
  - `ops/runbooks/scaling-response.md`
- load-test package:
  - `ops/load-tests/README.md`
  - `ops/load-tests/k6/*`
- performance smoke workflow:
  - `.github/workflows/performance-smoke.yml`

## 8. Phased Execution Plan

1. Baseline: run k6 scripts against current prod-like stack; capture CPU/memory/request metrics.
2. Tune: adjust HPA thresholds and replica floors by service.
3. Data migration: move persistent state to PostgreSQL/Redis/Kafka with backward-compatible adapters.
4. Isolation tiering: introduce tenant classes and dedicated resource pools.
5. Multi-region: add active-passive failover, then evaluate active-active for read-heavy traffic.

## 9. Verification

- `kubectl kustomize infra/k8s/overlays/prod`
- `python3 -m compileall services/ingestion-service/app services/rag-service/app`
- `npm run build`
- run at least one k6 script from `ops/load-tests/k6/` against a deployed environment
