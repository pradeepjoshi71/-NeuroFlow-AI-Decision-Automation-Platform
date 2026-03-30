# NeuroFlow Docker Stack

This directory contains container build assets and a full local orchestration stack for NeuroFlow.

## Files

- `Dockerfile.node`: reusable Node.js service image build (gateway + control-plane services)
- `Dockerfile.python`: reusable Python service image build (ingestion + RAG)
- `Dockerfile.web`: production static frontend image (Nginx)
- `docker-compose.yml`: complete platform stack including app services plus PostgreSQL, Redis, and Kafka
- `keycloak/realm-neuroflow.json`: local Keycloak realm import for SSO/OAuth2 testing
- `../observability/`: OpenTelemetry Collector, Prometheus, Grafana, Tempo, Loki, and Promtail config
- `.env.example`: local environment template for compose

## Local Run

From repository root:

```bash
cp infra/docker/.env.example .env
docker compose -f infra/docker/docker-compose.yml up --build
```

Enable Keycloak-backed auth mode:

```bash
export NEUROFLOW_IDENTITY_AUTH_PROVIDER=keycloak
docker compose -f infra/docker/docker-compose.yml up --build
```

Main endpoints:

- Web app: `http://localhost:3000`
- API gateway: `http://localhost:8080`
- Keycloak: `http://localhost:8085` (admin console and OIDC endpoints)
- Grafana: `http://localhost:3001`
- Prometheus: `http://localhost:9090`
- Tempo: `http://localhost:3200`
- Loki: `http://localhost:3100`

## Notes

- The current backend implementation still uses SQLite for service state in this phase.
- Kafka is actively used for AI pipeline events, workflow triggers, analytics stream processing, and audit logging.
- PostgreSQL/Redis are provisioned in compose for upcoming state migrations.
- OpenTelemetry traces + metrics are exported from backend services to the local collector (`otel-collector`).
- Logs are aggregated through Promtail + Loki and visualized in Grafana.
