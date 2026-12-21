import { index, integer, real, sqliteTable, text } from "drizzle-orm/sqlite-core";
import { users } from "./auth.ts";

export const BARN_TYPES = ["home", "boarding", "training", "show_team"] as const;
export type BarnType = (typeof BARN_TYPES)[number];

export const HORSE_SEXES = ["mare", "gelding", "stallion", "filly", "colt"] as const;
export type HorseSex = (typeof HORSE_SEXES)[number];

export const HEIGHT_UNITS = ["hh", "cm"] as const;
export type HeightUnit = (typeof HEIGHT_UNITS)[number];

export const HORSE_STATUSES = ["active", "retired", "sold", "deceased"] as const;
export type HorseStatus = (typeof HORSE_STATUSES)[number];

/**
 * Physical farm / equestrian property (optional parent for multiple Barns).
 * When a barn and facility are the same thing, Barn has facilityId = null.
 */
export const facilities = sqliteTable(
  "facilities",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    address: text("address"),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    deletedByUserId: text("deleted_by_user_id").references(() => users.id),
  },
  (table) => [index("facilities_deleted_at_idx").on(table.deletedAt)],
);

/**
 * A stable, barn aisle, or trainer program. Optionally belongs to a Facility.
 */
export const barns = sqliteTable(
  "barns",
  {
    id: text("id").primaryKey(),
    facilityId: text("facility_id").references(() => facilities.id),
    name: text("name").notNull(),
    barnType: text("barn_type", { enum: BARN_TYPES }).notNull().default("home"),
    /** Used when standalone (facilityId is null), or overrides facility address. */
    address: text("address"),
    isSample: integer("is_sample", { mode: "boolean" }).notNull().default(false),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    deletedByUserId: text("deleted_by_user_id").references(() => users.id),
  },
  (table) => [
    index("barns_facility_id_idx").on(table.facilityId, table.deletedAt),
    index("barns_deleted_at_idx").on(table.deletedAt),
  ],
);

/**
 * Core horse record. Sensitive identifiers (microchip, USEF, registry numbers)
 * live encrypted in horse_identifiers, never in plaintext on this table.
 */
export const horses = sqliteTable(
  "horses",
  {
    id: text("id").primaryKey(),
    currentBarnId: text("current_barn_id").references(() => barns.id),
    barnName: text("barn_name").notNull(),
    registeredName: text("registered_name"),
    nicknamesJson: text("nicknames_json", { mode: "json" })
      .$type<string[]>()
      .notNull()
      .default([]),
    breed: text("breed"),
    sex: text("sex", { enum: HORSE_SEXES }),
    colour: text("colour"),
    foalYear: integer("foal_year"),
    /** Calendar date in YYYY-MM-DD format. */
    foalDate: text("foal_date"),
    heightValue: real("height_value"),
    heightUnit: text("height_unit", { enum: HEIGHT_UNITS })
      .notNull()
      .default("hh"),
    markings: text("markings"),
    importFrom: text("import_from"),
    /** Calendar date in YYYY-MM-DD format. */
    importDate: text("import_date"),
    importNotes: text("import_notes"),
    /** Manual latest Coggins date (YYYY-MM-DD); UI takes max with Coggins health records. */
    cogginsDate: text("coggins_date"),
    feedNotes: text("feed_notes"),
    exerciseNotes: text("exercise_notes"),
    photoAttachmentId: text("photo_attachment_id"),
    status: text("status", { enum: HORSE_STATUSES }).notNull().default("active"),
    /** Calendar date horse arrived at currentBarnId (YYYY-MM-DD). */
    arrivedOn: text("arrived_on"),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
    deletedAt: integer("deleted_at", { mode: "timestamp_ms" }),
    deletedByUserId: text("deleted_by_user_id").references(() => users.id),
  },
  (table) => [
    index("horses_current_barn_idx").on(table.currentBarnId, table.deletedAt),
    index("horses_status_idx").on(table.status, table.deletedAt),
  ],
);

/**
 * Historical log of barns where a horse has lived/trained.
 */
export const horseBarnPlacements = sqliteTable(
  "horse_barn_placements",
  {
    id: text("id").primaryKey(),
    horseId: text("horse_id")
      .notNull()
      .references(() => horses.id),
    barnId: text("barn_id").references(() => barns.id),
    barnNameSnapshot: text("barn_name_snapshot").notNull(),
    /** Calendar date in YYYY-MM-DD format. */
    arrivedOn: text("arrived_on").notNull(),
    /** Calendar date in YYYY-MM-DD format; null while currently placed here. */
    departedOn: text("departed_on"),
    notes: text("notes"),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt: integer("created_at", { mode: "timestamp_ms" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp_ms" }).notNull(),
  },
  (table) => [
    index("horse_barn_placements_horse_idx").on(table.horseId, table.departedOn),
    index("horse_barn_placements_barn_idx").on(table.barnId, table.departedOn),
  ],
);
