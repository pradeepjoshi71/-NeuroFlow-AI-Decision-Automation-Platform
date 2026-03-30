import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";

import type { AuthUser } from "@neuroflow/contracts";

interface UserRow extends AuthUser {
  password_hash: string;
}

export class IdentityRepository {
  private readonly db: DatabaseSync;

  constructor(sqlitePath: string) {
    mkdirSync(dirname(sqlitePath), { recursive: true });
    this.db = new DatabaseSync(sqlitePath);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL UNIQUE,
        full_name TEXT NOT NULL,
        password_hash TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);
  }

  createUser(input: {
    email: string;
    fullName: string;
    passwordHash: string;
  }): AuthUser {
    const now = new Date().toISOString();
    const id = randomUUID();
    this.db
      .prepare(
        `
        INSERT INTO users (id, email, full_name, password_hash, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?)
      `,
      )
      .run(id, input.email.toLowerCase(), input.fullName, input.passwordHash, now, now);
    return {
      id,
      email: input.email.toLowerCase(),
      fullName: input.fullName,
      createdAt: now,
      updatedAt: now,
    };
  }

  findUserByEmail(email: string): UserRow | null {
    const row = this.db
      .prepare(
        `
        SELECT
          id,
          email,
          full_name AS fullName,
          password_hash,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM users
        WHERE email = ?
      `,
      )
      .get(email.toLowerCase()) as UserRow | undefined;
    return row ?? null;
  }

  findUserById(id: string): UserRow | null {
    const row = this.db
      .prepare(
        `
        SELECT
          id,
          email,
          full_name AS fullName,
          password_hash,
          created_at AS createdAt,
          updated_at AS updatedAt
        FROM users
        WHERE id = ?
      `,
      )
      .get(id) as UserRow | undefined;
    return row ?? null;
  }
}
