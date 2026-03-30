# Load Testing

k6-based performance scripts for validating STEP 7 scaling assumptions.

## Prerequisites

- running NeuroFlow environment
- `k6` installed locally
- valid JWT bearer token and organization id

## Scripts

- `k6/query-load.js`: sustained RAG query traffic
- `k6/workflow-trigger-load.js`: workflow manual trigger traffic
- `k6/upload-spike.js`: upload burst simulation

## Example Commands

```bash
export BASE_URL=http://localhost:8080
export TOKEN=<jwt>
export ORG_ID=<organization-id>
k6 run ops/load-tests/k6/query-load.js
```

```bash
export BASE_URL=http://localhost:8080
export TOKEN=<jwt>
export ORG_ID=<organization-id>
export WORKFLOW_ID=<workflow-id>
k6 run ops/load-tests/k6/workflow-trigger-load.js
```

```bash
export BASE_URL=http://localhost:8080
export TOKEN=<jwt>
export ORG_ID=<organization-id>
k6 run ops/load-tests/k6/upload-spike.js
```
