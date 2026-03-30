import os
from dataclasses import dataclass
from typing import Any

from fastapi import FastAPI
from opentelemetry import metrics
from opentelemetry import trace
from opentelemetry.exporter.otlp.proto.http.metric_exporter import OTLPMetricExporter
from opentelemetry.exporter.otlp.proto.http.trace_exporter import OTLPSpanExporter
from opentelemetry.instrumentation.fastapi import FastAPIInstrumentor
from opentelemetry.instrumentation.httpx import HTTPXClientInstrumentor
from opentelemetry.sdk.metrics import MeterProvider
from opentelemetry.sdk.metrics.export import PeriodicExportingMetricReader
from opentelemetry.sdk.resources import Resource
from opentelemetry.sdk.trace import TracerProvider
from opentelemetry.sdk.trace.export import BatchSpanProcessor

_INITIALIZED = False


def _is_enabled() -> bool:
    raw = os.getenv("NEUROFLOW_OTEL_ENABLED", "true").strip().lower()
    return raw in {"1", "true", "yes", "on"}


def _otlp_endpoint() -> str:
    endpoint = os.getenv("OTEL_EXPORTER_OTLP_ENDPOINT", "http://otel-collector:4318")
    return endpoint.rstrip("/")


def _metric_export_interval_ms() -> int:
    try:
        value = int(os.getenv("NEUROFLOW_OTEL_METRIC_EXPORT_INTERVAL_MS", "10000"))
    except ValueError:
        return 10000
    return value if value > 0 else 10000


def configure_observability(service_name: str) -> None:
    global _INITIALIZED
    if _INITIALIZED or not _is_enabled():
        return

    endpoint = _otlp_endpoint()
    resource = Resource.create(
        {
            "service.name": service_name,
            "service.version": "0.1.0",
            "deployment.environment.name": os.getenv("NEUROFLOW_DEPLOYMENT_ENV", "local"),
        }
    )

    tracer_provider = TracerProvider(resource=resource)
    tracer_provider.add_span_processor(
        BatchSpanProcessor(
            OTLPSpanExporter(endpoint=f"{endpoint}/v1/traces"),
        )
    )
    trace.set_tracer_provider(tracer_provider)

    metric_reader = PeriodicExportingMetricReader(
        OTLPMetricExporter(endpoint=f"{endpoint}/v1/metrics"),
        export_interval_millis=_metric_export_interval_ms(),
    )
    meter_provider = MeterProvider(resource=resource, metric_readers=[metric_reader])
    metrics.set_meter_provider(meter_provider)

    _INITIALIZED = True


@dataclass(frozen=True)
class RagTelemetry:
    tracer: Any
    query_latency_ms: Any
    stage_latency_ms: Any
    indexing_latency_ms: Any

    def record_query_latency(self, duration_ms: float, attributes: dict[str, Any]) -> None:
        self.query_latency_ms.record(max(duration_ms, 0.0), attributes)

    def record_stage_latency(self, stage: str, duration_ms: float, attributes: dict[str, Any]) -> None:
        self.stage_latency_ms.record(
            max(duration_ms, 0.0),
            {
                "ai.stage": stage,
                **attributes,
            },
        )

    def record_indexing_latency(self, duration_ms: float, attributes: dict[str, Any]) -> None:
        self.indexing_latency_ms.record(max(duration_ms, 0.0), attributes)


def build_telemetry(service_name: str) -> RagTelemetry:
    tracer = trace.get_tracer(service_name)
    meter = metrics.get_meter(service_name)
    return RagTelemetry(
        tracer=tracer,
        query_latency_ms=meter.create_histogram(
            "neuroflow_ai_query_latency_ms",
            unit="ms",
            description="Latency of RAG query operations in milliseconds",
        ),
        stage_latency_ms=meter.create_histogram(
            "neuroflow_ai_pipeline_stage_latency_ms",
            unit="ms",
            description="Latency of AI pipeline stages in milliseconds",
        ),
        indexing_latency_ms=meter.create_histogram(
            "neuroflow_ai_indexing_latency_ms",
            unit="ms",
            description="Latency of indexing operations in milliseconds",
        ),
    )


def instrument_fastapi(app: FastAPI) -> None:
    if not _is_enabled():
        return

    FastAPIInstrumentor.instrument_app(app)
    httpx_instrumentor = HTTPXClientInstrumentor()
    if not httpx_instrumentor.is_instrumented_by_opentelemetry:
        httpx_instrumentor.instrument()
