# Scaling Response Runbook

## Purpose

Operational response for sustained load spikes or capacity saturation in NeuroFlow.

## Trigger Conditions

- API gateway CPU > 75% for 10+ minutes
- RAG query p95 > 4 seconds for 10+ minutes
- ingestion backlog or workflow queue latency above SLO
- repeated HPA maxed-out state for core services

## Immediate Actions

1. Confirm blast radius using gateway and service-level metrics.
2. Verify current replica counts:
   - `kubectl -n neuroflow get deploy`
   - `kubectl -n neuroflow get hpa`
3. Check if HPA is already at max replicas.
4. If maxed out, increase HPA ceiling:
   - edit `infra/k8s/overlays/prod/hpa.yaml`
   - apply updated overlay
5. Scale node pool capacity if pods are pending due to insufficient resources.

## Service-Specific Levers

- gateway: increase replicas and reduce expensive synchronous downstream calls
- rag: increase replicas, tune `top_k`, and reduce debug payload usage in high-traffic windows
- ingestion: increase replicas and enforce upload size limits during spikes
- workflow: increase replicas and shorten poll interval only if DB pressure remains acceptable

## Stabilization and Follow-up

1. Re-run synthetic checks and key user journey tests.
2. Record incident timeline and scaling actions taken.
3. Update baseline capacity numbers and HPA targets after recovery.
4. Schedule post-incident load replay with k6 scripts in `ops/load-tests/`.
