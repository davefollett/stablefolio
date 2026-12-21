import { createDb, type AppDb } from "@/db/client.ts";
import { auditEvents, type AuditAction } from "@/db/schema/security.ts";
import { newId } from "./crypto.ts";

const REDACTED_KEYS = new Set([
  "value",
  "valueCiphertext",
  "valueIv",
  "valueBlindIndex",
  "password",
  "token",
  "tokenHash",
  "accessToken",
  "refreshToken",
  "idToken",
]);

export function redactForAudit(
  record: Record<string, unknown> | null | undefined,
): string | null {
  if (!record) return null;
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    clean[key] = REDACTED_KEYS.has(key) ? "[REDACTED]" : value;
  }
  return JSON.stringify(clean);
}

export interface AuditEventInput {
  actorUserId?: string | null;
  facilityId?: string | null;
  barnId?: string | null;
  horseId?: string | null;
  entityType: string;
  entityId: string;
  action: AuditAction;
  before?: Record<string, unknown> | null;
  after?: Record<string, unknown> | null;
}

/**
 * Appends an immutable audit event with sensitive fields automatically redacted.
 */
export async function writeAuditEvent(
  dbOrD1: AppDb | D1Database,
  input: AuditEventInput,
): Promise<string> {
  const db = "select" in dbOrD1 ? dbOrD1 : createDb(dbOrD1);
  const id = newId();
  await db.insert(auditEvents).values({
    id,
    actorUserId: input.actorUserId ?? null,
    facilityId: input.facilityId ?? null,
    barnId: input.barnId ?? null,
    horseId: input.horseId ?? null,
    entityType: input.entityType,
    entityId: input.entityId,
    action: input.action,
    beforeJson: redactForAudit(input.before),
    afterJson: redactForAudit(input.after),
    createdAt: new Date(),
  });
  return id;
}
