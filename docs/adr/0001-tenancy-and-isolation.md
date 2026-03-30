# ADR 0001: Tenancy and Isolation Model

## Status
Accepted

## Context
NeuroFlow must support many organizations on shared infrastructure while preserving strict tenant isolation and allowing future dedicated deployments.

## Decision
Adopt a two-phase tenancy model:

- Default tier: shared services + shared PostgreSQL, row-level isolation via `tenant_id`
- Enterprise tier: optional dedicated data plane (database/vector index/namespace)

## Consequences
- Faster initial delivery and lower infra cost
- Requires rigorous tenant guardrails in every service and query path
- Smooth migration path for compliance-heavy customers
