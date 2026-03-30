import type { ServiceHealth } from "@neuroflow/contracts";
import type { Attributes, Counter, Histogram } from "@opentelemetry/api";
import { metrics } from "@opentelemetry/api";
import { getNodeAutoInstrumentations } from "@opentelemetry/auto-instrumentations-node";
import { OTLPMetricExporter } from "@opentelemetry/exporter-metrics-otlp-http";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { PeriodicExportingMetricReader } from "@opentelemetry/sdk-metrics";
import { NodeSDK } from "@opentelemetry/sdk-node";

export function buildHealthPayload(
  service: string,
  details: Record<string, unknown> = {},
): ServiceHealth {
  return {
    status: "ok",
    service,
    timestamp: new Date().toISOString(),
    details,
  };
}

export function redactSecret(value: string | undefined | null): string {
  if (!value) {
    return "";
  }
  if (value.length <= 8) {
    return "********";
  }
  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}

interface NodeObservabilityInitOptions {
  serviceName: string;
  serviceVersion?: string;
  deploymentEnvironment?: string;
}

interface FastifyRequestMetricsHookable {
  addHook(name: "onRequest" | "onResponse", handler: (...args: unknown[]) => Promise<void> | void): void;
}

interface FastifyLikeRequest {
  method?: string;
  routeOptions?: {
    url?: string;
  };
  url?: string;
  raw?: {
    method?: string;
    url?: string;
  };
  [key: string]: unknown;
}

interface FastifyLikeReply {
  statusCode?: number;
}

interface ServiceMetrics {
  httpServerDurationMs: Histogram;
  httpServerRequestsTotal: Counter;
  aiLatencyMs: Histogram;
}

const REQUEST_START_KEY = "__neuroflow_request_start_hrtime";
const serviceMetrics = new Map<string, ServiceMetrics>();
let otelSdk: NodeSDK | null = null;
let otelStarted = false;

function isObservabilityEnabled(): boolean {
  const raw = process.env.NEUROFLOW_OTEL_ENABLED ?? "true";
  return ["1", "true", "yes", "on"].includes(raw.trim().toLowerCase());
}

function normalizeOtlpEndpoint(value: string): string {
  return value.endsWith("/") ? value.slice(0, -1) : value;
}

function parseHeaderPairs(raw: string | undefined): Record<string, string> {
  if (!raw) {
    return {};
  }

  const headers: Record<string, string> = {};
  for (const pair of raw.split(",")) {
    const [name, ...valueParts] = pair.split("=");
    const headerName = name?.trim();
    const headerValue = valueParts.join("=").trim();
    if (!headerName || !headerValue) {
      continue;
    }
    headers[headerName] = headerValue;
  }
  return headers;
}

function getServiceMetrics(serviceName: string): ServiceMetrics {
  const existing = serviceMetrics.get(serviceName);
  if (existing) {
    return existing;
  }

  const meter = metrics.getMeter("neuroflow-observability", "1.0.0");
  const created: ServiceMetrics = {
    httpServerDurationMs: meter.createHistogram("neuroflow_http_server_duration_ms", {
      description: "Inbound HTTP request duration in milliseconds",
      unit: "ms",
    }),
    httpServerRequestsTotal: meter.createCounter("neuroflow_http_server_requests_total", {
      description: "Inbound HTTP request count",
    }),
    aiLatencyMs: meter.createHistogram("neuroflow_ai_latency_ms", {
      description: "AI pipeline operation latency in milliseconds",
      unit: "ms",
    }),
  };

  serviceMetrics.set(serviceName, created);
  return created;
}

function getMethod(request: FastifyLikeRequest): string {
  return (
    request.method ??
    request.raw?.method ??
    "UNKNOWN"
  ).toUpperCase();
}

function getRoute(request: FastifyLikeRequest): string {
  return request.routeOptions?.url ?? request.url ?? request.raw?.url ?? "unknown";
}

export async function initNodeObservability(
  options: NodeObservabilityInitOptions,
): Promise<void> {
  if (!isObservabilityEnabled() || otelStarted) {
    return;
  }

  const endpoint = normalizeOtlpEndpoint(
    process.env.OTEL_EXPORTER_OTLP_ENDPOINT ?? "http://otel-collector:4318",
  );
  const headers = parseHeaderPairs(process.env.OTEL_EXPORTER_OTLP_HEADERS);
  const exportIntervalMs = Number(process.env.NEUROFLOW_OTEL_METRIC_EXPORT_INTERVAL_MS ?? "10000");

  const metricReader = new PeriodicExportingMetricReader({
    exporter: new OTLPMetricExporter({
      url: `${endpoint}/v1/metrics`,
      headers,
    }),
    exportIntervalMillis:
      Number.isFinite(exportIntervalMs) && exportIntervalMs > 0 ? exportIntervalMs : 10000,
  });

  otelSdk = new NodeSDK({
    resource: resourceFromAttributes({
      "service.name": options.serviceName,
      "service.version": options.serviceVersion ?? "0.1.0",
      "deployment.environment.name":
        options.deploymentEnvironment ?? process.env.NEUROFLOW_DEPLOYMENT_ENV ?? "local",
    }),
    traceExporter: new OTLPTraceExporter({
      url: `${endpoint}/v1/traces`,
      headers,
    }),
    metricReader,
    instrumentations: [
      getNodeAutoInstrumentations({
        "@opentelemetry/instrumentation-fs": {
          enabled: false,
        },
      }),
    ],
  });

  await otelSdk.start();
  otelStarted = true;
}

export async function shutdownNodeObservability(): Promise<void> {
  if (!otelSdk) {
    return;
  }
  await otelSdk.shutdown();
  otelSdk = null;
  otelStarted = false;
}

export function attachFastifyRequestMetrics(
  app: FastifyRequestMetricsHookable,
  serviceName: string,
): void {
  if (!isObservabilityEnabled()) {
    return;
  }

  const metricsState = getServiceMetrics(serviceName);

  app.addHook("onRequest", async (requestLike) => {
    const request = requestLike as FastifyLikeRequest;
    request[REQUEST_START_KEY] = process.hrtime.bigint();
  });

  app.addHook("onResponse", async (requestLike, replyLike) => {
    const request = requestLike as FastifyLikeRequest;
    const reply = replyLike as FastifyLikeReply;
    const started = request[REQUEST_START_KEY];
    if (typeof started !== "bigint") {
      return;
    }

    const durationMs = Number(process.hrtime.bigint() - started) / 1_000_000;
    const commonAttributes: Attributes = {
      "service.name": serviceName,
      "http.request.method": getMethod(request),
      "http.route": getRoute(request),
      "http.response.status_code": reply.statusCode ?? 0,
    };

    metricsState.httpServerDurationMs.record(durationMs, commonAttributes);
    metricsState.httpServerRequestsTotal.add(1, commonAttributes);
  });
}

export function recordAiLatency(
  serviceName: string,
  operation: string,
  durationMs: number,
  attributes: Attributes = {},
): void {
  if (!isObservabilityEnabled()) {
    return;
  }

  const normalizedDuration = Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : 0;
  const metricsState = getServiceMetrics(serviceName);
  metricsState.aiLatencyMs.record(normalizedDuration, {
    "service.name": serviceName,
    "ai.operation": operation,
    ...attributes,
  });
}
