# Services

Domain services for NeuroFlow.

Core async communication is event-driven through Kafka topics for AI pipeline, workflow triggers, analytics, and audit streams.
Services are instrumented with OpenTelemetry for distributed tracing and metrics export.

- `api-gateway`: edge routing, auth enforcement, and rate limiting
- `identity-service`: local JWT auth + Keycloak OIDC/SSO orchestration and token introspection
- `tenant-service`: organizations, teams, memberships, and API key lifecycle
- `ingestion-service`: uploads, parsing, chunk preparation
- `rag-service`: embeddings, retrieval, grounded answer generation
- `workflow-service`: rule engine and orchestration runtime
- `analytics-service`: AI-assisted analytics and reporting
- `agent-service`: autonomous agent execution
- `usage-service`: usage metering and quotas
- `billing-service`: plan and billing integration
- `notification-service`: outbound notifications
