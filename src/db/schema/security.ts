import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { users } from "./auth.ts";
import { barns, facilities, horses } from "./core.ts";

export const IDENTIFIER_TYPES = [
  "microchip",
  "usef",
  "breed_registry",
  "fei",
  "ushja",
  "state_association",
  "passport",
  "other",
] as const;
export type IdentifierType = (typeof IDENTIFIER_TYPES)[number];

export const AUDIT_ACTIONS = [
  "create",
  "update",
  "soft_delete",
  "restore",
  "transfer",
  "share_grant",
  "share_revoke",
  "decrypt_read",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/**
 * Encrypted sensitive horse identifiers (microchip, USEF, breed registry, etc.).
 * Values are encrypted at the application layer in the Worker using Web Crypto AES-GCM
 * with a Cloudflare Worker Secret; plaintext values are NEVER stored in D1.
 */
export const horseIdentifiers = sqliteTable(
  "horse_identifiers",
  {
    id: text("id").primaryKey(),
    horseId: text("horse_id")
      .notNull()
      .references(() => horses.id),
    identifierType: text("identifier_type", {
      enum: IDENTIFIER_TYPES,
    }).notNull(),
    /** Registry / governing body name (e.g. USEF, Oldenburg, FEI, state association). */
    authorityName: text("authority_name"),
    /** Optional membership tier (e.g. Life, Annual). */
    membershipTier: text("membership_tier"),
    /** Base64-encoded AES-256-GCM ciphertext (includes auth tag). */
    valueCiphertext: text("value_ciphertext").notNull(),
    /** Base64-encoded 96-bit (12-byte) random IV unique per encryption. */
    valueIv: text("value_iv").notNull(),
    /** Key version identifier for zero-downtime key rotation. */
    keyVersion: integer("key_version").notNull().default(1),
    /** Optional keyed HMAC-SHA256 blind index for exact-match deduplication without decrypting. */
    valueBlindIndex: text("value_blind_index"),
    notes: text("notes"),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    deletedByUserId: text("deleted_by_user_id").references(() => users.id),
  },
  (table) => [
    index("horse_identifiers_horse_idx").on(table.horseId, table.deletedAt),
    index("horse_identifiers_blind_idx").on(
      table.identifierType,
      table.valueBlindIndex,
    ),
  ],
);

/**
 * Append-only audit log recording who changed what and when.
 * Sensitive/encrypted fields MUST be redacted before writing beforeJson/afterJson.
 */
export const auditEvents = sqliteTable(
  "audit_events",
  {
    id: text("id").primaryKey(),
    actorUserId: text("actor_user_id").references(() => users.id),
    facilityId: text("facility_id").references(() => facilities.id),
    barnId: text("barn_id").references(() => barns.id),
    horseId: text("horse_id").references(() => horses.id),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    action: text("action", { enum: AUDIT_ACTIONS }).notNull(),
    beforeJson: text("before_json"),
    afterJson: text("after_json"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("audit_events_entity_idx").on(table.entityType, table.entityId),
    index("audit_events_horse_idx").on(table.horseId, table.createdAt),
    index("audit_events_barn_idx").on(table.barnId, table.createdAt),
    index("audit_events_actor_idx").on(table.actorUserId, table.createdAt),
  ],
);
