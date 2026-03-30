# NeuroFlow Kubernetes Deployment

Kubernetes manifests are organized as a Kustomize base plus environment overlays.

## Layout

- `base/`: shared resources for all environments
- `overlays/dev`: local/dev cluster settings
- `overlays/prod`: production scaling, ingress TLS, autoscaling, and disruption budgets
  - includes `scaling-profile.md` for recommended baseline capacity and limits

## Prerequisites

- Kubernetes cluster
- NGINX ingress controller
- Kafka cluster (or managed Kafka endpoint) reachable at the configured broker address
- `kubectl` and `kustomize` (or `kubectl apply -k`)

## Deploy (Dev)

```bash
kubectl create namespace neuroflow --dry-run=client -o yaml | kubectl apply -f -
kubectl create secret generic neuroflow-platform-secrets \
  --namespace neuroflow \
  --from-literal=NEUROFLOW_JWT_SECRET='<strong-secret>' \
  --from-literal=NEUROFLOW_INTERNAL_TOKEN='<strong-internal-token>' \
  --from-literal=NEUROFLOW_KEYCLOAK_CLIENT_SECRET='<keycloak-client-secret>' \
  --from-literal=OPENAI_API_KEY='<openai-key>' \
  --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -k infra/k8s/overlays/dev
```

## Deploy (Prod)

```bash
kubectl create namespace neuroflow --dry-run=client -o yaml | kubectl apply -f -
kubectl create secret generic neuroflow-platform-secrets \
  --namespace neuroflow \
  --from-literal=NEUROFLOW_JWT_SECRET='<strong-secret>' \
  --from-literal=NEUROFLOW_INTERNAL_TOKEN='<strong-internal-token>' \
  --from-literal=NEUROFLOW_KEYCLOAK_CLIENT_SECRET='<keycloak-client-secret>' \
  --from-literal=OPENAI_API_KEY='<openai-key>' \
  --dry-run=client -o yaml | kubectl apply -f -
kubectl apply -k infra/k8s/overlays/prod
```

## Notes

- Current app services persist local SQLite state to PVCs for this phase.
- For production hardening, migrate SQLite persistence to managed PostgreSQL/Redis while keeping Kafka as the event backbone.
- Keycloak can be run in-cluster or external; set `identityAuthProvider` and `keycloak*` values in `base/configmap.yaml`.
- Backend deployments are pre-wired for OpenTelemetry export through `OTEL_EXPORTER_OTLP_ENDPOINT`.
- Ensure an `otel-collector` service is reachable in-cluster (or update `otelExporterOtlpEndpoint` in `base/configmap.yaml`).
