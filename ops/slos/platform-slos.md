# NeuroFlow Service Level Objectives

## Scope

Primary external user journey SLOs measured at API gateway and web ingress.

## Availability SLOs

- API Gateway availability: **99.9%** monthly
- RAG query endpoint availability (`POST /v1/organizations/:id/query`): **99.5%** monthly
- Document upload endpoint availability (`POST /v1/organizations/:id/documents/upload`): **99.5%** monthly

## Latency SLOs

- `GET /v1/organizations`: p95 < **300 ms**
- `POST /v1/organizations/:id/query`: p95 < **4.0 s**
- `POST /v1/organizations/:id/workflows/:workflowId/trigger`: p95 < **800 ms**

## Data Pipeline SLOs

- Upload-to-index completion (accepted upload to indexed status): p95 < **180 s**
- Workflow queue-to-start latency: p95 < **20 s**

## Error Budget Policy

- burn rate > 2x over 1 hour: freeze non-critical releases
- burn rate > 5x over 15 minutes: trigger incident response
- recovery window requires rollback or mitigation before feature releases resume
