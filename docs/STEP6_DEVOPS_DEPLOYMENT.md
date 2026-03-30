# NeuroFlow STEP 6: DevOps and Deployment

STEP 6 introduces deployable infrastructure and delivery automation for NeuroFlow.

## Implemented DevOps Assets

## 1. Containerization

Added reusable Docker build definitions:

- `infra/docker/Dockerfile.node`: Node.js services
- `infra/docker/Dockerfile.python`: FastAPI services
- `infra/docker/Dockerfile.web`: production web UI (Nginx static hosting)
- `infra/docker/nginx.conf`: SPA-friendly routing config

## 2. Local Platform Orchestration

Added a complete compose stack:

- `infra/docker/docker-compose.yml`
- `infra/docker/.env.example`

Stack includes:

- web app
- API gateway
- identity, tenant, usage, workflow, ingestion, RAG services
- PostgreSQL, Redis, Kafka containers for runtime dependency baseline
- OpenTelemetry Collector + Prometheus + Grafana + Tempo + Loki + Promtail for observability

## 3. Kubernetes Deployment Model

Added Kustomize manifests:

- `infra/k8s/base/*`: namespace, configmap, PVCs, deployments, services, ingress
- `infra/k8s/overlays/dev/*`: developer overlay
- `infra/k8s/overlays/prod/*`: production overlay with HPA, PDB, scaling, TLS ingress patch

Deployment docs:

- `infra/k8s/README.md`

## 4. CI/CD Pipelines

Added GitHub Actions workflows:

- `.github/workflows/ci.yml`
  - Node build/typecheck
  - web build verification
  - Python dependency + compile verification
- `.github/workflows/release-images.yml`
  - builds and publishes service images to GHCR
- `.github/workflows/deploy-k8s.yml`
  - manual deployment to `dev` or `prod` overlay
  - injects runtime secrets into Kubernetes namespace before apply

## 5. Operations Baseline

Added foundational ops docs:

- `ops/runbooks/deployment.md`
- `ops/slos/platform-slos.md`
- `ops/incident-response/severity-playbook.md`

## 6. Observability Baseline

- distributed tracing with OpenTelemetry SDKs (Node + FastAPI)
- metrics collection via OpenTelemetry -> Collector -> Prometheus
- centralized log aggregation via Loki + Promtail
- Grafana datasources + prebuilt dashboard for HTTP and AI latency
- dedicated architecture doc: `docs/OBSERVABILITY_OTEL.md`

## Deployment Workflow

1. CI verifies build/test readiness.
2. Release workflow builds and pushes service images.
3. Deploy workflow selects overlay + image tag and applies manifests.
4. Rollout checks verify core deployments.

## Current Tradeoffs

- service persistence is still SQLite-backed for this phase; PVCs are used in Kubernetes
- PostgreSQL/Redis/Kafka are provisioned in Docker compose as forward-compatible infra dependencies
- secrets are injected at deploy-time; no External Secrets/Vault integration yet
- ingress and autoscaling are included, but service mesh and progressive delivery are deferred

## Verification

Minimum validation for STEP 6:

- `docker compose -f infra/docker/docker-compose.yml config`
- `kubectl kustomize infra/k8s/overlays/dev`
- `kubectl kustomize infra/k8s/overlays/prod`
