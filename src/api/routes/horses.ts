import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { createDb } from "@/db/client.ts";
import { horseOwnerships } from "@/db/schema/access.ts";
import {
  barns,
  HEIGHT_UNITS,
  HORSE_SEXES,
  HORSE_STATUSES,
  horseBarnPlacements,
  horses,
} from "@/db/schema/core.ts";
import { writeAuditEvent } from "@/lib/audit.ts";
import { newId } from "@/lib/crypto.ts";
import { canManageOwnedHorses } from "@/lib/entitlements.ts";
import { getBarnPermissions, getHorsePermissions } from "@/lib/permissions.ts";
import { getHorseDetailForUser, listAccessibleHorses } from "@/lib/queries.ts";
import { validateHorseHeight } from "@/lib/validation.ts";
import type { ApiHonoEnv } from "../types.ts";

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const optionalIsoDate = z
  .string()
  .trim()
  .refine((v) => v === "" || isoDateRegex.test(v), "Use YYYY-MM-DD date format")
  .optional()
  .nullable();

const createHorseSchema = z.object({
  barnName: z.string().trim().min(1, "Barn name is required").max(120),
  registeredName: z.string().trim().max(180).optional().nullable(),
  nicknames: z.array(z.string().trim().min(1).max(60)).max(10).optional(),
  breed: z.string().trim().max(100).optional().nullable(),
  sex: z.enum(HORSE_SEXES).optional().nullable(),
  colour: z.string().trim().max(60).optional().nullable(),
  foalYear: z.number().int().min(1950).max(2100).optional().nullable(),
  foalDate: optionalIsoDate,
  heightValue: z.number().positive().max(300).optional().nullable(),
  heightUnit: z.enum(HEIGHT_UNITS).default("hh"),
  currentBarnId: z.string().trim().min(1).optional().nullable(),
  arrivedOn: optionalIsoDate,
  markings: z.string().trim().max(1000).optional().nullable(),
  importFrom: z.string().trim().max(120).optional().nullable(),
  importDate: optionalIsoDate,
  importNotes: z.string().trim().max(1000).optional().nullable(),
  cogginsDate: optionalIsoDate,
  feedNotes: z.string().trim().max(2000).optional().nullable(),
  exerciseNotes: z.string().trim().max(2000).optional().nullable(),
});

const updateHorseSchema = createHorseSchema.partial().extend({
  status: z.enum(HORSE_STATUSES).optional(),
});

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function emptyToNull(v: string | null | undefined): string | null | undefined {
  if (v === undefined) return undefined;
  if (v === null) return null;
  const trimmed = v.trim();
  return trimmed === "" ? null : trimmed;
}

export const horsesRoutes = new Hono<ApiHonoEnv>();

horsesRoutes.get("/horses", async (c) => {
  const user = c.get("user")!;
  const db = createDb(c.get("env").DB);
  const items = await listAccessibleHorses(db, user.id);
  return c.json({ horses: items });
});

horsesRoutes.post("/horses", async (c) => {
  const user = c.get("user")!;
  const entitled = await canManageOwnedHorses(user.id);
  if (!entitled) {
    return c.json({ error: "Active owner plan required to add horses." }, 402);
  }

  const raw = await c.req.json().catch(() => null);
  const parsed = createHorseSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid horse payload" },
      400,
    );
  }

  const db = createDb(c.get("env").DB);
  const data = parsed.data;
  const heightError = validateHorseHeight(data.heightValue, data.heightUnit);
  if (heightError) {
    return c.json({ error: heightError }, 400);
  }
  let barnSnapshotName: string | null = null;

  if (data.currentBarnId) {
    const barnPerms = await getBarnPermissions(db, user.id, data.currentBarnId);
    if (!barnPerms.canView) {
      return c.json({ error: "Selected barn not found or inaccessible." }, 403);
    }
    const [barnRow] = await db
      .select({ name: barns.name })
      .from(barns)
      .where(and(eq(barns.id, data.currentBarnId), isNull(barns.deletedAt)))
      .limit(1);
    if (!barnRow) {
      return c.json({ error: "Selected barn not found." }, 404);
    }
    barnSnapshotName = barnRow.name;
  }

  const now = new Date();
  const horseId = newId();
  const foalDate = emptyToNull(data.foalDate) ?? null;
  const foalYear = foalDate
    ? Number(foalDate.slice(0, 4))
    : (data.foalYear ?? null);
  const arrivedOn = emptyToNull(data.arrivedOn) ?? (data.currentBarnId ? todayIso() : null);

  await db.insert(horses).values({
    id: horseId,
    currentBarnId: data.currentBarnId ?? null,
    barnName: data.barnName,
    registeredName: emptyToNull(data.registeredName) ?? null,
    nicknamesJson: data.nicknames ?? [],
    breed: emptyToNull(data.breed) ?? null,
    sex: data.sex ?? null,
    colour: emptyToNull(data.colour) ?? null,
    foalYear,
    foalDate,
    heightValue: data.heightValue ?? null,
    heightUnit: data.heightUnit,
    markings: emptyToNull(data.markings) ?? null,
    importFrom: emptyToNull(data.importFrom) ?? null,
    importDate: emptyToNull(data.importDate) ?? null,
    importNotes: emptyToNull(data.importNotes) ?? null,
    cogginsDate: emptyToNull(data.cogginsDate) ?? null,
    feedNotes: emptyToNull(data.feedNotes) ?? null,
    exerciseNotes: emptyToNull(data.exerciseNotes) ?? null,
    status: "active",
    arrivedOn,
    createdByUserId: user.id,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(horseOwnerships).values({
    id: newId(),
    horseId,
    userId: user.id,
    shareBps: 10000,
    isPrimaryOwner: true,
    startsAt: now,
    acquisitionType: "initial",
    createdByUserId: user.id,
    createdAt: now,
    updatedAt: now,
  });

  if (data.currentBarnId && barnSnapshotName) {
    await db.insert(horseBarnPlacements).values({
      id: newId(),
      horseId,
      barnId: data.currentBarnId,
      barnNameSnapshot: barnSnapshotName,
      arrivedOn: arrivedOn ?? todayIso(),
      createdByUserId: user.id,
      createdAt: now,
      updatedAt: now,
    });
  }

  await writeAuditEvent(db, {
    actorUserId: user.id,
    barnId: data.currentBarnId ?? null,
    horseId,
    entityType: "horse",
    entityId: horseId,
    action: "create",
    after: {
      barnName: data.barnName,
      currentBarnId: data.currentBarnId ?? null,
    },
  });

  return c.json({ horse: { id: horseId, barnName: data.barnName } }, 201);
});

horsesRoutes.get("/horses/:horseId", async (c) => {
  const user = c.get("user")!;
  const horseId = c.req.param("horseId");
  const db = createDb(c.get("env").DB);

  const detail = await getHorseDetailForUser(db, user.id, horseId);
  if (!detail) return c.json({ error: "Not found" }, 404);

  return c.json(detail);
});

horsesRoutes.patch("/horses/:horseId", async (c) => {
  const user = c.get("user")!;
  const horseId = c.req.param("horseId");
  const raw = await c.req.json().catch(() => null);
  const parsed = updateHorseSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid horse update" },
      400,
    );
  }

  const db = createDb(c.get("env").DB);
  const perms = await getHorsePermissions(db, user.id, horseId);
  if (!perms.canView) return c.json({ error: "Not found" }, 404);

  const data = parsed.data;
  const changedKeys = Object.keys(data);
  const careOnly =
    changedKeys.length > 0 &&
    changedKeys.every((k) => k === "feedNotes" || k === "exerciseNotes");

  if (careOnly) {
    if (!perms.canEditCare) return c.json({ error: "Forbidden" }, 403);
  } else if (!perms.canEditProfile) {
    return c.json({ error: "Forbidden" }, 403);
  }

  const [existing] = await db
    .select()
    .from(horses)
    .where(and(eq(horses.id, horseId), isNull(horses.deletedAt)))
    .limit(1);
  if (!existing) return c.json({ error: "Not found" }, 404);

  const effectiveHeightValue =
    data.heightValue !== undefined ? data.heightValue : existing.heightValue;
  const effectiveHeightUnit = data.heightUnit ?? existing.heightUnit;
  const heightError = validateHorseHeight(
    effectiveHeightValue,
    effectiveHeightUnit,
  );
  if (heightError) {
    return c.json({ error: heightError }, 400);
  }

  const now = new Date();
  let newBarnSnapshotName: string | null = null;
  const barnChanging =
    data.currentBarnId !== undefined &&
    (data.currentBarnId || null) !== existing.currentBarnId;

  if (barnChanging && data.currentBarnId) {
    const barnPerms = await getBarnPermissions(db, user.id, data.currentBarnId);
    if (!barnPerms.canView) {
      return c.json({ error: "Destination barn not accessible." }, 403);
    }
    const [barnRow] = await db
      .select({ name: barns.name })
      .from(barns)
      .where(and(eq(barns.id, data.currentBarnId), isNull(barns.deletedAt)))
      .limit(1);
    if (!barnRow) return c.json({ error: "Destination barn not found." }, 404);
    newBarnSnapshotName = barnRow.name;
  }

  const nextFoalDate =
    data.foalDate !== undefined ? emptyToNull(data.foalDate) : undefined;
  const derivedFoalYear =
    nextFoalDate && nextFoalDate.length >= 4
      ? Number(nextFoalDate.slice(0, 4))
      : data.foalYear;

  const updates: Partial<typeof horses.$inferInsert> = {
    ...(data.barnName !== undefined ? { barnName: data.barnName } : {}),
    ...(data.registeredName !== undefined
      ? { registeredName: emptyToNull(data.registeredName) ?? null }
      : {}),
    ...(data.nicknames !== undefined ? { nicknamesJson: data.nicknames } : {}),
    ...(data.breed !== undefined ? { breed: emptyToNull(data.breed) ?? null } : {}),
    ...(data.sex !== undefined ? { sex: data.sex } : {}),
    ...(data.colour !== undefined
      ? { colour: emptyToNull(data.colour) ?? null }
      : {}),
    ...(nextFoalDate !== undefined ? { foalDate: nextFoalDate } : {}),
    ...(derivedFoalYear !== undefined ? { foalYear: derivedFoalYear } : {}),
    ...(data.heightValue !== undefined
      ? { heightValue: data.heightValue }
      : {}),
    ...(data.heightUnit !== undefined ? { heightUnit: data.heightUnit } : {}),
    ...(data.markings !== undefined
      ? { markings: emptyToNull(data.markings) ?? null }
      : {}),
    ...(data.importFrom !== undefined
      ? { importFrom: emptyToNull(data.importFrom) ?? null }
      : {}),
    ...(data.importDate !== undefined
      ? { importDate: emptyToNull(data.importDate) ?? null }
      : {}),
    ...(data.importNotes !== undefined
      ? { importNotes: emptyToNull(data.importNotes) ?? null }
      : {}),
    ...(data.cogginsDate !== undefined
      ? { cogginsDate: emptyToNull(data.cogginsDate) ?? null }
      : {}),
    ...(data.feedNotes !== undefined
      ? { feedNotes: emptyToNull(data.feedNotes) ?? null }
      : {}),
    ...(data.exerciseNotes !== undefined
      ? { exerciseNotes: emptyToNull(data.exerciseNotes) ?? null }
      : {}),
    ...(data.status !== undefined ? { status: data.status } : {}),
    ...(data.currentBarnId !== undefined
      ? {
          currentBarnId: data.currentBarnId || null,
          arrivedOn:
            emptyToNull(data.arrivedOn) ??
            (barnChanging && data.currentBarnId ? todayIso() : existing.arrivedOn),
        }
      : data.arrivedOn !== undefined
        ? { arrivedOn: emptyToNull(data.arrivedOn) ?? null }
        : {}),
    updatedAt: now,
  };

  await db.update(horses).set(updates).where(eq(horses.id, horseId));

  if (barnChanging) {
    const moveDate = emptyToNull(data.arrivedOn) ?? todayIso();
    await db
      .update(horseBarnPlacements)
      .set({ departedOn: moveDate, updatedAt: now })
      .where(
        and(
          eq(horseBarnPlacements.horseId, horseId),
          isNull(horseBarnPlacements.departedOn),
        ),
      );

    if (data.currentBarnId && newBarnSnapshotName) {
      await db.insert(horseBarnPlacements).values({
        id: newId(),
        horseId,
        barnId: data.currentBarnId,
        barnNameSnapshot: newBarnSnapshotName,
        arrivedOn: moveDate,
        createdByUserId: user.id,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  await writeAuditEvent(db, {
    actorUserId: user.id,
    barnId: updates.currentBarnId ?? existing.currentBarnId,
    horseId,
    entityType: "horse",
    entityId: horseId,
    action: "update",
    before: {
      barnName: existing.barnName,
      currentBarnId: existing.currentBarnId,
      status: existing.status,
    },
    after: updates as Record<string, unknown>,
  });

  return c.json({ ok: true, id: horseId });
});

horsesRoutes.delete("/horses/:horseId", async (c) => {
  const user = c.get("user")!;
  const horseId = c.req.param("horseId");
  const db = createDb(c.get("env").DB);

  const perms = await getHorsePermissions(db, user.id, horseId);
  if (!perms.canView) return c.json({ error: "Not found" }, 404);
  if (!perms.canTransferOrDelete) return c.json({ error: "Forbidden" }, 403);

  const now = new Date();
  await db
    .update(horses)
    .set({ deletedAt: now, deletedByUserId: user.id, updatedAt: now })
    .where(and(eq(horses.id, horseId), isNull(horses.deletedAt)));

  await writeAuditEvent(db, {
    actorUserId: user.id,
    horseId,
    entityType: "horse",
    entityId: horseId,
    action: "soft_delete",
  });

  return c.json({ ok: true, id: horseId });
});

horsesRoutes.post("/horses/:horseId/restore", async (c) => {
  const user = c.get("user")!;
  const horseId = c.req.param("horseId");
  const db = createDb(c.get("env").DB);

  // Verify caller is an active owner of this soft-deleted horse
  const [ownership] = await db
    .select({ id: horseOwnerships.id })
    .from(horseOwnerships)
    .where(
      and(
        eq(horseOwnerships.horseId, horseId),
        eq(horseOwnerships.userId, user.id),
        isNull(horseOwnerships.endsAt),
      ),
    )
    .limit(1);

  if (!ownership) return c.json({ error: "Not found" }, 404);

  const now = new Date();
  await db
    .update(horses)
    .set({ deletedAt: null, deletedByUserId: null, updatedAt: now })
    .where(eq(horses.id, horseId));

  await writeAuditEvent(db, {
    actorUserId: user.id,
    horseId,
    entityType: "horse",
    entityId: horseId,
    action: "restore",
  });

  return c.json({ ok: true, id: horseId });
});
