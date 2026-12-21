import {
  index,
  integer,
  sqliteTable,
  text,
  type AnySQLiteColumn,
} from "drizzle-orm/sqlite-core";

export const UNIT_SYSTEMS = ["imperial", "metric"] as const;
export type UnitSystem = (typeof UNIT_SYSTEMS)[number];

export const PRIMARY_ROLES = [
  "horse_owner",
  "barn_owner",
  "facility_owner",
  "trainer",
  "rider",
  "provider",
] as const;
export type PrimaryRole = (typeof PRIMARY_ROLES)[number];

export const SYSTEM_ROLES = ["user", "admin"] as const;
export type SystemRole = (typeof SYSTEM_ROLES)[number];

/**
 * Better Auth core tables + Stablefolio profile & parent-managed minor support.
 * Table names match Better Auth's Drizzle adapter defaults (singular) or explicit mapping.
 */
export const users = sqliteTable(
  "users",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    email: text("email").notNull().unique(),
    emailVerified: integer("email_verified", { mode: "boolean" })
      .notNull()
      .default(false),
    image: text("image"),
    phone: text("phone"),
    timezone: text("timezone").notNull().default("America/New_York"),
    unitSystem: text("unit_system", { enum: UNIT_SYSTEMS })
      .notNull()
      .default("imperial"),
    primaryRole: text("primary_role", { enum: PRIMARY_ROLES })
      .notNull()
      .default("horse_owner"),
    /**
     * Platform-level role. NEVER settable from public signup; defaults to "user".
     * Only "admin" users may access /admin and /api/v1/admin/*.
     */
    systemRole: text("system_role", { enum: SYSTEM_ROLES })
      .notNull()
      .default("user"),
    smsOptInAt: integer("sms_opt_in_at", { mode: "timestamp_ms" }),
    /**
     * Optional parent/guardian link for minor riders with their own login.
     * Allows the managing adult owner to administer, pause, or revoke the minor's access.
     */
    managedByUserId: text("managed_by_user_id").references(
      (): AnySQLiteColumn => users.id,
      { onDelete: "set null" },
    ),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("users_managed_by_idx").on(table.managedByUserId)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull().unique(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("sessions_user_id_idx").on(table.userId)],
);

export const accounts = sqliteTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: integer("access_token_expires_at", {
      mode: "timestamp_ms",
    }),
    refreshTokenExpiresAt: integer("refresh_token_expires_at", {
      mode: "timestamp_ms",
    }),
    scope: text("scope"),
    password: text("password"),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("accounts_user_id_idx").on(table.userId)],
);

export const verifications = sqliteTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [index("verifications_identifier_idx").on(table.identifier)],
);
