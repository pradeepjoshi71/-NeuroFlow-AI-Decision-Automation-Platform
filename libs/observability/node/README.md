# NeuroFlow Observability

Shared observability toolkit for Node.js services.

## Features

- health payload helpers
- sensitive value redaction helpers
- OpenTelemetry bootstrap for traces + metrics export
- Fastify request duration/request count metrics hooks
- AI operation latency metric helper

## Runtime Controls

- `NEUROFLOW_OTEL_ENABLED` (default: `true`)
- `OTEL_EXPORTER_OTLP_ENDPOINT` (default: `http://otel-collector:4318`)
- `NEUROFLOW_OTEL_METRIC_EXPORT_INTERVAL_MS` (default: `10000`)
