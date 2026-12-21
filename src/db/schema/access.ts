import { sql } from "drizzle-orm";
import {
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
import { users } from "./auth.ts";
import { barns, facilities, horses } from "./core.ts";

export const FACILITY_ROLES = ["facility_admin", "facility_manager"] as const;
export type FacilityRole = (typeof FACILITY_ROLES)[number];

export const BARN_ROLES = [
  "barn_admin",
  "barn_manager",
  "trainer",
  "owner_member",
  "rider",
  "provider",
  "viewer",
] as const;
export type BarnRole = (typeof BARN_ROLES)[number];

export const HORSE_SHARE_ROLES = [
  "lease_rider",
  "rider",
  "trainer",
  "provider",
  "viewer",
] as const;
export type HorseShareRole = (typeof HORSE_SHARE_ROLES)[number];

export const PROVIDER_TYPES = [
  "vet",
  "farrier",
  "dentist",
  "saddle_fitter",
  "blanket_repair",
  "bodywork",
  "chiropractor",
  "red_light",
  "pemf",
  "other",
] as const;
export type ProviderType = (typeof PROVIDER_TYPES)[number];

export const MEMBERSHIP_STATUSES = ["active", "suspended", "removed"] as const;
export type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

export const HORSE_SCOPES = ["all", "selected"] as const;
export type HorseScope = (typeof HORSE_SCOPES)[number];

export const ACQUISITION_TYPES = [
  "initial",
  "co_owner_added",
  "sale_transfer",
  "gift",
] as const;
export type AcquisitionType = (typeof ACQUISITION_TYPES)[number];

export const INVITE_TYPES = [
  "facility_member",
  "barn_member",
  "co_owner",
  "horse_share",
  "horse_transfer",
] as const;
export type InviteType = (typeof INVITE_TYPES)[number];

/**
 * Granular per-membership / per-share capability overrides.
 * When null/omitted, authorization falls back to the role preset defaults.
 */
export interface PermissionOverrides {
  canViewCosts?: boolean;
  canViewSensitiveIds?: boolean;
  canEditHealth?: boolean;
  canAddHealth?: boolean;
  canEditGear?: boolean;
  canEditMeds?: boolean;
  canEditShows?: boolean;
  canAddResults?: boolean;
  canLogStats?: boolean;
  canManageCalendar?: boolean;
}

/**
 * Time-bounded horse ownership (supports co-owners with share splits and sale transfers).
 * Leases NEVER create rows here; leases live in horse_shares with rider rights only.
 */
export const horseOwnerships = sqliteTable(
  "horse_ownerships",
  {
    id: text("id").primaryKey(),
    horseId: text("horse_id")
      .notNull()
      .references(() => horses.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    /** Basis points (1..10000, where 10000 = 100.00%, 5000 = 50.00%). */
    shareBps: integer("share_bps").notNull().default(10000),
    isPrimaryOwner: integer("is_primary_owner", { mode: "boolean" })
      .notNull()
      .default(false),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
    /** Null while ownership is active; set when sold/transferred/ended. */
    endsAt: integer("ends_at", { mode: "timestamp_ms" }),
    acquisitionType: text("acquisition_type", { enum: ACQUISITION_TYPES })
      .notNull()
      .default("initial"),
    /** Optional cutoff timestamp if seller limits historical visibility on transfer. */
    historyVisibleFrom: integer("history_visible_from", {
      mode: "timestamp_ms",
    }),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("horse_ownerships_user_active_idx").on(table.userId, table.endsAt),
    index("horse_ownerships_horse_active_idx").on(table.horseId, table.endsAt),
    uniqueIndex("horse_ownerships_active_unique")
      .on(table.horseId, table.userId)
      .where(sql`${table.endsAt} IS NULL`),
  ],
);

/**
 * Facility-level membership (used when multiple barns share a physical facility).
 */
export const facilityMemberships = sqliteTable(
  "facility_memberships",
  {
    id: text("id").primaryKey(),
    facilityId: text("facility_id")
      .notNull()
      .references(() => facilities.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    role: text("role", { enum: FACILITY_ROLES }).notNull(),
    status: text("status", { enum: MEMBERSHIP_STATUSES })
      .notNull()
      .default("active"),
    invitedByUserId: text("invited_by_user_id").references(() => users.id),
    joinedAt: integer("joined_at", { mode: "timestamp_ms" }).notNull(),
    removedAt: integer("removed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("facility_memberships_user_idx").on(table.userId, table.status),
    uniqueIndex("facility_memberships_active_unique")
      .on(table.facilityId, table.userId)
      .where(sql`${table.status} = 'active'`),
  ],
);

/**
 * Barn-level membership and role assignment.
 */
export const barnMemberships = sqliteTable(
  "barn_memberships",
  {
    id: text("id").primaryKey(),
    barnId: text("barn_id")
      .notNull()
      .references(() => barns.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    role: text("role", { enum: BARN_ROLES }).notNull(),
    providerType: text("provider_type", { enum: PROVIDER_TYPES }),
    horseScope: text("horse_scope", { enum: HORSE_SCOPES })
      .notNull()
      .default("all"),
    permissionsJson: text("permissions_json", {
      mode: "json",
    }).$type<PermissionOverrides | null>(),
    status: text("status", { enum: MEMBERSHIP_STATUSES })
      .notNull()
      .default("active"),
    invitedByUserId: text("invited_by_user_id").references(() => users.id),
    joinedAt: integer("joined_at", { mode: "timestamp_ms" }).notNull(),
    removedAt: integer("removed_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("barn_memberships_user_idx").on(table.userId, table.status),
    index("barn_memberships_barn_idx").on(table.barnId, table.status),
    uniqueIndex("barn_memberships_active_unique")
      .on(table.barnId, table.userId)
      .where(sql`${table.status} = 'active'`),
  ],
);

/**
 * Horses explicitly covered by a barn_membership when horse_scope = 'selected'.
 */
export const barnMembershipHorses = sqliteTable(
  "barn_membership_horses",
  {
    membershipId: text("membership_id")
      .notNull()
      .references(() => barnMemberships.id, { onDelete: "cascade" }),
    horseId: text("horse_id")
      .notNull()
      .references(() => horses.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.membershipId, table.horseId] }),
    index("barn_membership_horses_horse_idx").on(table.horseId),
  ],
);

/**
 * Direct time-bounded per-horse access independent of barn membership.
 * Covers lease riders, minor/family riders, prospective buyers (viewers),
 * and off-barn trainers or providers.
 */
export const horseShares = sqliteTable(
  "horse_shares",
  {
    id: text("id").primaryKey(),
    horseId: text("horse_id")
      .notNull()
      .references(() => horses.id),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    role: text("role", { enum: HORSE_SHARE_ROLES }).notNull(),
    providerType: text("provider_type", { enum: PROVIDER_TYPES }),
    permissionsJson: text("permissions_json", {
      mode: "json",
    }).$type<PermissionOverrides | null>(),
    startsAt: integer("starts_at", { mode: "timestamp_ms" }).notNull(),
    endsAt: integer("ends_at", { mode: "timestamp_ms" }),
    grantedByUserId: text("granted_by_user_id")
      .notNull()
      .references(() => users.id),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("horse_shares_user_idx").on(table.userId, table.revokedAt),
    index("horse_shares_horse_idx").on(table.horseId, table.revokedAt),
    uniqueIndex("horse_shares_active_unique")
      .on(table.horseId, table.userId)
      .where(sql`${table.revokedAt} IS NULL AND ${table.endsAt} IS NULL`),
  ],
);

/**
 * Pending email invitations for facilities, barns, co-ownership, shares, or transfers.
 * Stores only SHA-256 hash of the invite token (never plaintext token).
 */
export const invitations = sqliteTable(
  "invitations",
  {
    id: text("id").primaryKey(),
    inviteType: text("invite_type", { enum: INVITE_TYPES }).notNull(),
    email: text("email").notNull(),
    facilityId: text("facility_id").references(() => facilities.id),
    barnId: text("barn_id").references(() => barns.id),
    horseId: text("horse_id").references(() => horses.id),
    role: text("role").notNull(),
    shareBps: integer("share_bps"),
    horseScope: text("horse_scope", { enum: HORSE_SCOPES }),
    permissionsJson: text("permissions_json", {
      mode: "json",
    }).$type<PermissionOverrides | null>(),
    tokenHash: text("token_hash").notNull().unique(),
    invitedByUserId: text("invited_by_user_id")
      .notNull()
      .references(() => users.id),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    acceptedByUserId: text("accepted_by_user_id").references(() => users.id),
    acceptedAt: integer("accepted_at", { mode: "timestamp_ms" }),
    revokedAt: integer("revoked_at", { mode: "timestamp_ms" }),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("invitations_email_idx").on(table.email, table.acceptedAt),
    index("invitations_barn_idx").on(table.barnId),
    index("invitations_horse_idx").on(table.horseId),
  ],
);
