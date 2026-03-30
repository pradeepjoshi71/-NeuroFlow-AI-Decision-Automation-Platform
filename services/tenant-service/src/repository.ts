import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

import type {
  ApiKeySummary,
  Membership,
  MembershipRole,
  Organization,
  OrganizationSummary,
  Team,
} from "@neuroflow/contracts";

interface MembershipRow extends Membership {}
interface OrganizationRow extends Organization {}
interface TeamRow extends Team {}

interface ApiKeyRow extends ApiKeySummary {
  key_hash: string;
  scopes_json: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function hashApiKey(apiKey: string): string {
  return createHash("sha256").update(apiKey).digest("hex");
}

export function generateApiKey(): { plainText: string; prefix: string; hash: string } {
  const secret = randomBytes(24).toString("hex");
  const plainText = `nf_live_${secret}`;
  return {
    plainText,
    prefix: plainText.slice(0, 12),
    hash: hashApiKey(plainText),
  };
}

export function slugifyOrganizationName(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || `org-${randomUUID().slice(0, 8)}`;
}

export class TenantRepository {
  private readonly db: DatabaseSync;

  constructor(sqlitePath: string) {
    mkdirSync(dirname(sqlitePath), { recursive: true });
    this.db = new DatabaseSync(sqlitePath);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS organizations (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        slug TEXT NOT NULL UNIQUE,
        created_by TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS teams (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS memberships (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        user_id TEXT NOT NULL,
        role TEXT NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE(organization_id, user_id)
      );

      CREATE TABLE IF NOT EXISTS api_keys (
        id TEXT PRIMARY KEY,
        organization_id TEXT NOT NULL,
        name TEXT NOT NULL,
        key_prefix TEXT NOT NULL,
        key_hash TEXT NOT NULL UNIQUE,
        scopes_json TEXT NOT NULL,
        created_by TEXT NOT NULL,
        last_used_at TEXT,
        revoked_at TEXT,
        created_at TEXT NOT NULL
      );
    `);
  }

  createOrganization(input: {
    name: string;
    slug?: string;
    createdBy: string;
  }): Organization {
    const createdAt = nowIso();
    const id = randomUUID();
    const baseSlug = input.slug ? slugifyOrganizationName(input.slug) : slugifyOrganizationName(input.name);
    const slug = this.organizationSlugExists(baseSlug)
      ? `${baseSlug}-${randomUUID().slice(0, 6)}`
      : baseSlug;

    this.db
      .prepare(
        `
        INSERT INTO organizations (id, name, slug, created_by, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `,
      )
      .run(id, input.name.trim(), slug, input.createdBy, createdAt, createdAt);

    this.upsertMembership({
      organizationId: id,
      userId: input.createdBy,
      role: "owner",
    });

    return {
      id,
      name: input.name.trim(),
      slug,
      createdBy: input.createdBy,
      createdAt,
      updatedAt: createdAt,
    };
  }

  listOrganizationsForUser(userId: string): OrganizationSummary[] {
    return this.db
      .prepare(
        `
        SELECT
          o.id,
          o.name,
          o.slug,
          o.created_by AS createdBy,
          o.created_at AS createdAt,
          o.updated_at AS updatedAt,
          m.role AS role
        FROM organizations o
        JOIN memberships m ON m.organization_id = o.id
        WHERE m.user_id = ?
        ORDER BY o.created_at ASC
      `,
      )
      .all(userId) as unknown as OrganizationSummary[];
  }

  getOrganization(organizationId: string): Organization | null {
    const row = this.db
      .prepare(
        `
        SELECT
          id,
          name,
          slug,
          created_by AS createdBy,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM organizations
        WHERE id = ?
      `,
      )
      .get(organizationId) as OrganizationRow | undefined;
    return row ?? null;
  }

  createTeam(input: { organizationId: string; name: string }): Team {
    const team = {
      id: randomUUID(),
      organizationId: input.organizationId,
      name: input.name.trim(),
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    this.db
      .prepare(
        `
        INSERT INTO teams (id, organization_id, name, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?)
      `,
      )
      .run(team.id, team.organizationId, team.name, team.createdAt, team.updatedAt);
    return team;
  }

  listTeams(organizationId: string): Team[] {
    return this.db
      .prepare(
        `
        SELECT
          id,
          organization_id AS organizationId,
          name,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM teams
        WHERE organization_id = ?
        ORDER BY created_at ASC
      `,
      )
      .all(organizationId) as unknown as TeamRow[];
  }

  upsertMembership(input: {
    organizationId: string;
    userId: string;
    role: MembershipRole;
  }): Membership {
    const existing = this.findMembership(input.organizationId, input.userId);
    const membership = existing ?? {
      id: randomUUID(),
      organizationId: input.organizationId,
      userId: input.userId,
      role: input.role,
      createdAt: nowIso(),
    };
    this.db
      .prepare(
        `
        INSERT INTO memberships (id, organization_id, user_id, role, created_at)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(organization_id, user_id) DO UPDATE SET role = excluded.role
      `,
      )
      .run(membership.id, input.organizationId, input.userId, input.role, membership.createdAt);
    return {
      ...membership,
      role: input.role,
    };
  }

  listMemberships(organizationId: string): Membership[] {
    return this.db
      .prepare(
        `
        SELECT
          id,
          organization_id AS organizationId,
          user_id AS userId,
          role,
          created_at AS createdAt
        FROM memberships
        WHERE organization_id = ?
        ORDER BY created_at ASC
      `,
      )
      .all(organizationId) as unknown as MembershipRow[];
  }

  findMembership(organizationId: string, userId: string): Membership | null {
    const row = this.db
      .prepare(
        `
        SELECT
          id,
          organization_id AS organizationId,
          user_id AS userId,
          role,
          created_at AS createdAt
        FROM memberships
        WHERE organization_id = ? AND user_id = ?
      `,
      )
      .get(organizationId, userId) as MembershipRow | undefined;
    return row ?? null;
  }

  issueApiKey(input: {
    organizationId: string;
    name: string;
    scopes: string[];
    createdBy: string;
  }): ApiKeySummary & { apiKey: string } {
    const generated = generateApiKey();
    const createdAt = nowIso();
    const apiKey = {
      id: randomUUID(),
      organizationId: input.organizationId,
      name: input.name.trim(),
      keyPrefix: generated.prefix,
      scopes: input.scopes,
      createdBy: input.createdBy,
      createdAt,
      lastUsedAt: null,
      revokedAt: null,
      apiKey: generated.plainText,
    };
    this.db
      .prepare(
        `
        INSERT INTO api_keys (
          id, organization_id, name, key_prefix, key_hash, scopes_json,
          created_by, last_used_at, revoked_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `,
      )
      .run(
        apiKey.id,
        apiKey.organizationId,
        apiKey.name,
        apiKey.keyPrefix,
        generated.hash,
        JSON.stringify(apiKey.scopes),
        apiKey.createdBy,
        null,
        null,
        apiKey.createdAt,
      );
    return apiKey;
  }

  listApiKeys(organizationId: string): ApiKeySummary[] {
    const rows = this.db
      .prepare(
        `
        SELECT
          id,
          organization_id AS organizationId,
          name,
          key_prefix AS keyPrefix,
          key_hash,
          scopes_json,
          created_by AS createdBy,
          last_used_at AS lastUsedAt,
          revoked_at AS revokedAt,
          created_at AS createdAt
        FROM api_keys
        WHERE organization_id = ?
        ORDER BY created_at DESC
      `,
      )
      .all(organizationId) as unknown as ApiKeyRow[];
    return rows.map((row) => ({
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      keyPrefix: row.keyPrefix,
      scopes: JSON.parse(row.scopes_json) as string[],
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      lastUsedAt: row.lastUsedAt,
      revokedAt: row.revokedAt,
    }));
  }

  revokeApiKey(organizationId: string, apiKeyId: string): ApiKeySummary | null {
    const row = this.db
      .prepare(
        `
        SELECT
          id,
          organization_id AS organizationId,
          name,
          key_prefix AS keyPrefix,
          key_hash,
          scopes_json,
          created_by AS createdBy,
          last_used_at AS lastUsedAt,
          revoked_at AS revokedAt,
          created_at AS createdAt
        FROM api_keys
        WHERE organization_id = ? AND id = ?
      `,
      )
      .get(organizationId, apiKeyId) as ApiKeyRow | undefined;
    if (!row) {
      return null;
    }

    const revokedAt = row.revokedAt ?? nowIso();
    if (!row.revokedAt) {
      this.db
        .prepare("UPDATE api_keys SET revoked_at = ? WHERE id = ?")
        .run(revokedAt, row.id);
    }

    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      keyPrefix: row.keyPrefix,
      scopes: JSON.parse(row.scopes_json) as string[],
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      lastUsedAt: row.lastUsedAt,
      revokedAt,
    };
  }

  introspectApiKey(rawApiKey: string): ApiKeySummary | null {
    const row = this.db
      .prepare(
        `
        SELECT
          id,
          organization_id AS organizationId,
          name,
          key_prefix AS keyPrefix,
          key_hash,
          scopes_json,
          created_by AS createdBy,
          last_used_at AS lastUsedAt,
          revoked_at AS revokedAt,
          created_at AS createdAt
        FROM api_keys
        WHERE key_hash = ? AND revoked_at IS NULL
      `,
      )
      .get(hashApiKey(rawApiKey)) as ApiKeyRow | undefined;
    if (!row) {
      return null;
    }
    const lastUsedAt = nowIso();
    this.db
      .prepare("UPDATE api_keys SET last_used_at = ? WHERE id = ?")
      .run(lastUsedAt, row.id);
    return {
      id: row.id,
      organizationId: row.organizationId,
      name: row.name,
      keyPrefix: row.keyPrefix,
      scopes: JSON.parse(row.scopes_json) as string[],
      createdBy: row.createdBy,
      createdAt: row.createdAt,
      lastUsedAt,
      revokedAt: row.revokedAt,
    };
  }

  private organizationSlugExists(slug: string): boolean {
    const row = this.db
      .prepare("SELECT 1 AS found FROM organizations WHERE slug = ?")
      .get(slug) as { found: number } | undefined;
    return Boolean(row?.found);
  }
}
