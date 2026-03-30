# NeuroFlow

Production-grade AI SaaS platform for document intelligence, workflow automation, analytics, and autonomous agents.

This repository is organized as a modular monorepo with service boundaries aligned to domain responsibilities.

## Delivery Progress

- [x] STEP 1: Architecture and system design
- [x] STEP 2: AI pipeline (RAG)
- [x] STEP 3: Backend services
- [x] STEP 4: Workflow engine
- [x] STEP 5: Frontend UI
- [x] STEP 6: DevOps and deployment
- [x] STEP 7: Scaling strategy

## Monorepo Structure

- `services/`: backend microservices (Node.js + Python FastAPI)
- `apps/`: user-facing web applications
- `libs/`: shared contracts, SDKs, events, observability modules
- `infra/`: Docker, Kubernetes, Helm, Terraform
- `ops/`: runbooks, SLOs, incident response
- `docs/`: architecture, ADRs, diagrams

See `docs/STEP1_ARCHITECTURE.md` for the full STEP 1 blueprint.
See `docs/STEP2_RAG_PIPELINE.md` for the STEP 2 implementation details.
See `docs/STEP3_BACKEND_SERVICES.md` for the STEP 3 control-plane backend implementation.
See `docs/STEP4_WORKFLOW_ENGINE.md` for the STEP 4 workflow engine implementation.
See `docs/STEP5_FRONTEND_UI.md` for the STEP 5 frontend implementation.
See `docs/STEP6_DEVOPS_DEPLOYMENT.md` for the STEP 6 DevOps and deployment implementation.
See `docs/STEP7_SCALING_STRATEGY.md` for the STEP 7 scaling strategy implementation.
