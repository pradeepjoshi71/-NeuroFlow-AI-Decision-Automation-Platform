# Deployment Runbook

## Purpose

Operational procedure for releasing NeuroFlow to Kubernetes with rollback readiness.

## Preconditions

- CI pipeline green on target commit/tag
- Container images available in registry
- `kubectl` access to target cluster
- deployment secrets present in namespace `neuroflow`

## Deployment Steps

1. Select target overlay (`dev` or `prod`) and image tag.
2. Confirm namespace and secret:
   - `kubectl get ns neuroflow`
   - `kubectl -n neuroflow get secret neuroflow-platform-secrets`
3. Apply overlay:
   - `kubectl apply -k infra/k8s/overlays/<env>`
4. Monitor rollout:
   - `kubectl -n neuroflow rollout status deploy/api-gateway`
   - `kubectl -n neuroflow rollout status deploy/neuroflow-web`
   - `kubectl -n neuroflow rollout status deploy/rag-service`
5. Validate health endpoints:
   - `GET /healthz` via ingress
   - sample auth + organization + query request through gateway

## Rollback

1. Identify last known good image tag.
2. Re-run deploy workflow with previous tag.
3. If urgent and single-service failure:
   - `kubectl -n neuroflow rollout undo deploy/<service-name>`
4. Re-run smoke checks before closing incident.

## Post-Deployment Checks

- error rate for gateway under normal threshold
- p95 latency for `/v1/organizations/:id/query` within SLO
- no workflow worker crash loops
- ingestion and rag services healthy
