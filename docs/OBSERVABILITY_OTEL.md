# NeuroFlow Observability (OpenTelemetry)

This document describes the production-style observability implementation for NeuroFlow.

## Stack Components

- OpenTelemetry SDK in Node.js services (`api-gateway`, `identity`, `tenant`, `usage`, `workflow`)
- OpenTelemetry SDK + FastAPI/HTTPX instrumentation in AI services (`rag-service`, `ingestion-service`)
- OpenTelemetry Collector (`otel-collector`) as telemetry ingress
- Prometheus for metrics storage/scraping
- Tempo for distributed traces
- Loki + Promtail for centralized logs
- Grafana for dashboards and cross-signal exploration

## Signal Flow

### Traces

1. Services create traces/spans via OpenTelemetry instrumentation.
2. OTLP traces are exported to OpenTelemetry Collector (`:4318`).
3. Collector exports traces to Tempo.
4. Grafana reads traces from Tempo.

### Metrics

1. Services emit request and AI latency metrics via OpenTelemetry meters.
2. Collector exposes aggregated Prometheus metrics endpoint (`:9464`).
3. Prometheus scrapes Collector metrics.
4. Grafana dashboards query Prometheus.

### Logs

1. Services write structured stdout logs.
2. Promtail tails Docker logs via Docker service discovery.
3. Logs are pushed to Loki.
4. Grafana explores logs and correlates with traces.

## AI Latency Metrics

Node + Python services emit AI-centric latency metrics, including:

- `neuroflow_ai_latency_ms`
- `neuroflow_ai_query_latency_ms`
- `neuroflow_ai_pipeline_stage_latency_ms`
- `neuroflow_ai_indexing_latency_ms`
- `neuroflow_ai_document_processing_latency_ms`

These metrics support p95/p99 dashboards for query latency, indexing latency, and stage-by-stage bottlenecks.

## Local Endpoints (Docker)

- Grafana: `http://localhost:3001`
- Prometheus: `http://localhost:9090`
- Tempo: `http://localhost:3200`
- Loki: `http://localhost:3100`
- OTLP HTTP ingest: `http://localhost:4318`

## Key Config Files

- `infra/observability/otel-collector-config.yaml`
- `infra/observability/prometheus/prometheus.yml`
- `infra/observability/tempo/tempo-config.yaml`
- `infra/observability/loki/loki-config.yaml`
- `infra/observability/promtail/promtail-config.yaml`
- `infra/observability/grafana/provisioning/datasources/datasources.yml`
- `infra/observability/grafana/dashboards/neuroflow-observability.json`

## Environment Flags

Common runtime controls:

- `NEUROFLOW_OTEL_ENABLED=true`
- `OTEL_EXPORTER_OTLP_ENDPOINT=http://otel-collector:4318`
- `OTEL_EXPORTER_OTLP_PROTOCOL=http/protobuf`
- `OTEL_TRACES_EXPORTER=otlp`
- `OTEL_METRICS_EXPORTER=otlp`
- `OTEL_LOGS_EXPORTER=none`

## Operational Notes

- Tracing and metrics use OpenTelemetry end-to-end.
- Logs are aggregated via Loki/Promtail and designed for trace correlation workflows in Grafana.
- Kubernetes base manifests now inject OpenTelemetry exporter env vars into backend services and assume an in-cluster `otel-collector` service.
