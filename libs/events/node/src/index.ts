import { randomUUID } from "node:crypto";

import type { UsageEventRequest, WorkflowEventRequest } from "@neuroflow/contracts";

export const NEUROFLOW_KAFKA_TOPICS = {
  aiPipeline: "neuroflow.ai.pipeline.v1",
  workflowTriggers: "neuroflow.workflow.trigger.v1",
  analyticsStream: "neuroflow.analytics.stream.v1",
  auditLog: "neuroflow.audit.log.v1",
} as const;

export type NeuroflowKafkaTopic =
  (typeof NEUROFLOW_KAFKA_TOPICS)[keyof typeof NEUROFLOW_KAFKA_TOPICS];

export const NEUROFLOW_EVENT_TYPES = {
  aiPipelineEvent: "ai.pipeline.event",
  workflowTriggerEvent: "workflow.trigger.event",
  analyticsUsageRecorded: "analytics.usage.recorded",
  auditLogRecorded: "audit.log.recorded",
} as const;

export type NeuroflowEventType =
  (typeof NEUROFLOW_EVENT_TYPES)[keyof typeof NEUROFLOW_EVENT_TYPES];

export interface EventEnvelope<TPayload> {
  eventId: string;
  eventType: NeuroflowEventType;
  eventVersion: number;
  occurredAt: string;
  producer: string;
  organizationId: string | null;
  traceId: string | null;
  payload: TPayload;
}

export interface AiPipelineEventPayload extends WorkflowEventRequest {
  stage: "upload" | "query";
}

export type WorkflowTriggerEventPayload = WorkflowEventRequest;

export interface AnalyticsUsageEventPayload extends UsageEventRequest {
  source: string;
  traceId?: string;
}

export interface AuditLogEventPayload {
  organizationId: string | null;
  actorType: "user" | "api_key" | "system";
  actorId: string;
  action: string;
  outcome: "succeeded" | "failed";
  resourceType: string;
  resourceId: string | null;
  details: Record<string, unknown>;
}

export type AiPipelineEventEnvelope = EventEnvelope<AiPipelineEventPayload>;
export type WorkflowTriggerEventEnvelope = EventEnvelope<WorkflowTriggerEventPayload>;
export type AnalyticsUsageEventEnvelope = EventEnvelope<AnalyticsUsageEventPayload>;
export type AuditLogEventEnvelope = EventEnvelope<AuditLogEventPayload>;

export function createEventEnvelope<TPayload>(input: {
  eventType: NeuroflowEventType;
  producer: string;
  payload: TPayload;
  organizationId?: string | null;
  traceId?: string | null;
  eventVersion?: number;
  eventId?: string;
  occurredAt?: string;
}): EventEnvelope<TPayload> {
  return {
    eventId: input.eventId ?? randomUUID(),
    eventType: input.eventType,
    eventVersion: input.eventVersion ?? 1,
    occurredAt: input.occurredAt ?? new Date().toISOString(),
    producer: input.producer,
    organizationId: input.organizationId ?? null,
    traceId: input.traceId ?? null,
    payload: input.payload,
  };
}
