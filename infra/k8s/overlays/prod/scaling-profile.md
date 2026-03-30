# Production Scaling Profile

This overlay is tuned for production traffic and resilience.

## Baseline

- API gateway: replica floor 4, HPA up to 12
- web app: replica floor 3, HPA up to 15
- rag service: replica floor 2, HPA up to 8
- ingestion service: replica floor 2, HPA up to 10
- workflow service: replica floor 2, HPA up to 6

## Pod Disruption Policy

- gateway and web maintain minimum available pods during node drains
- workflow and rag maintain minimum availability to preserve async processing continuity

## Recommended Cluster Capacity

- CPU: start with at least 16 vCPU worker capacity
- Memory: start with at least 48 GiB worker capacity
- autoscaler enabled for node pools with fast scale-up profile
