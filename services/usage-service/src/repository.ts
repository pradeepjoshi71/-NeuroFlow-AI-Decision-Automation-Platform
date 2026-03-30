import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type {
  UsageEventRecord,
  UsageEventRequest,
  UsageSummaryItem,
  UsageSummaryResponse,
} from "@neuroflow/contracts";
import type { AuditLogEventPayload } from "@neuroflow/events";

export interface AuditLogRecord extends AuditLogEventPayload {
  id: string;
  createdAt: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

export class UsageRepository {
  private readonly db: DatabaseSync;

  constructor(sqlitePath: string) {
    mkdirSync(dirname(sqlitePath), { recursive: true });
    this.db = new DatabaseSync(sqlitePath);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS usage_events (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        service TEXT NOT NULL,
        operation TEXT NOT NULL,
        units INTEGER NOT NULL,
        metadata_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS audit_logs (
        id TEXT PRIMARY KEY,
        organization_id TEXT,
        actor_type TEXT NOT NULL,
        actor_id TEXT NOT NULL,
        action TEXT NOT NULL,
        outcome TEXT NOT NULL,
        resource_type TEXT NOT NULL,
        resource_id TEXT,
        details_json TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);
    this.db.exec(`
      CREATE INDEX IF NOT EXISTS idx_audit_org_created
      ON audit_logs (organization_id, created_at)
    `);
  }

  recordEvent(input: UsageEventRequest): UsageEventRecord {
    const event: UsageEventRecord = {
      id: randomUUID(),
      organizationId: input.organizationId,
      actorType: input.actorType,
      actorId: input.actorId,
      service: input.service,
      operation: input.operation,
      units: input.units,
      metadata: input.metadata ?? {},
      createdAt: nowIso(),
    };
    this.db
      .prepare(
        `
        INSERT INTO usage_events (
          id, organization_id, actor_type, actor_id, service,
          operation, units, metadata_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        event.id,
        event.organizationId,
        event.actorType,
        event.actorId,
        event.service,
        event.operation,
        event.units,
        JSON.stringify(event.metadata),
        event.createdAt,
      );
    return event;
  }

  summarizeOrganizationUsage(input: {
    organizationId: string;
    periodStart: string;
    periodEnd: string;
  }): UsageSummaryResponse {
    const totals = this.db
      .prepare(
        `
        SELECT
          service,
          operation,
          COUNT(*) AS requestCount,
          COALESCE(SUM(units), 0) AS totalUnits
        FROM usage_events
        WHERE organization_id = ?
          AND created_at >= ?
          AND created_at <= ?
        GROUP BY service, operation
        ORDER BY service ASC, operation ASC
      `,
      )
      .all(input.organizationId, input.periodStart, input.periodEnd) as unknown as UsageSummaryItem[];
    return {
      organizationId: input.organizationId,
      periodStart: input.periodStart,
      periodEnd: input.periodEnd,
      totals,
    };
  }

  recordAuditLog(input: AuditLogEventPayload): AuditLogRecord {
    const record: AuditLogRecord = {
      id: randomUUID(),
      organizationId: input.organizationId,
      actorType: input.actorType,
      actorId: input.actorId,
      action: input.action,
      outcome: input.outcome,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      details: input.details ?? {},
      createdAt: nowIso(),
    };

    this.db
      .prepare(
        `
        INSERT INTO audit_logs (
          id, organization_id, actor_type, actor_id, action, outcome,
          resource_type, resource_id, details_json, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        record.id,
        record.organizationId,
        record.actorType,
        record.actorId,
        record.action,
        record.outcome,
        record.resourceType,
        record.resourceId,
        JSON.stringify(record.details),
        record.createdAt,
      );

    return record;
  }

  listAuditLogs(input: {
    organizationId: string;
    periodStart: string;
    periodEnd: string;
    limit: number;
  }): AuditLogRecord[] {
    const rows = this.db
      .prepare(
        `
        SELECT
          id,
          organization_id AS organizationId,
          actor_type AS actorType,
          actor_id AS actorId,
          action,
          outcome,
          resource_type AS resourceType,
          resource_id AS resourceId,
          details_json AS detailsJson,
          created_at AS createdAt
        FROM audit_logs
        WHERE organization_id = ?
          AND created_at >= ?
          AND created_at <= ?
        ORDER BY created_at DESC
        LIMIT ?
      `,
      )
      .all(
        input.organizationId,
        input.periodStart,
        input.periodEnd,
        Math.max(1, input.limit),
      ) as Array<{
      id: string;
      organizationId: string | null;
      actorType: AuditLogRecord["actorType"];
      actorId: string;
      action: string;
      outcome: AuditLogRecord["outcome"];
      resourceType: string;
      resourceId: string | null;
      detailsJson: string;
      createdAt: string;
    }>;

    return rows.map((row) => ({
      id: row.id,
      organizationId: row.organizationId,
      actorType: row.actorType,
      actorId: row.actorId,
      action: row.action,
      outcome: row.outcome,
      resourceType: row.resourceType,
      resourceId: row.resourceId,
      details: parseJson(row.detailsJson),
      createdAt: row.createdAt,
    }));
  }
}

function parseJson(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value);
    return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}
