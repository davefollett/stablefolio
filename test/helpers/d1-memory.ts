import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createDb, type AppDb } from "@/db/client.ts";

/**
 * Lightweight D1Database-compatible shim backed by Node 26's built-in `node:sqlite`.
 * Enables fast, zero-native-addon Vitest runs against our real Drizzle SQL migrations.
 */
class MemoryD1PreparedStatement {
  readonly #db: DatabaseSync;
  readonly #sql: string;
  #params: unknown[];

  constructor(db: DatabaseSync, sql: string, params: unknown[] = []) {
    this.#db = db;
    this.#sql = sql;
    this.#params = params;
  }

  bind(...values: unknown[]) {
    return new MemoryD1PreparedStatement(this.#db, this.#sql, values);
  }

  async first<T = Record<string, unknown>>(colName?: string): Promise<T | null> {
    const stmt = this.#db.prepare(this.#sql);
    const row = stmt.get(...(this.#params as never[])) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    if (colName) return (row[colName] as T) ?? null;
    return row as T;
  }

  async run() {
    const stmt = this.#db.prepare(this.#sql);
    const result = stmt.run(...(this.#params as never[]));
    return {
      success: true,
      meta: {
        changes: Number(result.changes),
        last_row_id: Number(result.lastInsertRowid),
      },
      results: [],
    };
  }

  async all<T = Record<string, unknown>>() {
    const stmt = this.#db.prepare(this.#sql);
    const rows = stmt.all(...(this.#params as never[])) as T[];
    return {
      success: true,
      meta: {},
      results: rows,
    };
  }

  async raw<T = unknown[]>(options?: { columnNames?: boolean }): Promise<T[]> {
    const stmt = this.#db.prepare(this.#sql);
    const rows = stmt.all(...(this.#params as never[])) as Record<
      string,
      unknown
    >[];
    const firstRow = rows[0];
    if (!firstRow) return [];
    const cols = Object.keys(firstRow);
    const values = rows.map((r) => cols.map((c) => r[c]));
    if (options?.columnNames) {
      return [cols, ...values] as unknown as T[];
    }
    return values as unknown as T[];
  }
}

export function createTestDb(): {
  db: AppDb;
  d1: D1Database;
  raw: DatabaseSync;
} {
  const raw = new DatabaseSync(":memory:");
  raw.exec("PRAGMA foreign_keys = ON;");

  const migrationsDir = path.resolve(process.cwd(), "migrations");
  const sqlFiles = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const file of sqlFiles) {
    const content = fs.readFileSync(path.join(migrationsDir, file), "utf8");
    const statements = content
      .split("--> statement-breakpoint")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const statement of statements) {
      raw.exec(statement);
    }
  }

  const d1Shim = {
    prepare(sql: string) {
      return new MemoryD1PreparedStatement(raw, sql);
    },
    async batch(statements: MemoryD1PreparedStatement[]) {
      const results = [];
      for (const s of statements) {
        results.push(await s.all());
      }
      return results;
    },
    async exec(sql: string) {
      raw.exec(sql);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;

  return { db: createDb(d1Shim), d1: d1Shim, raw };
}
