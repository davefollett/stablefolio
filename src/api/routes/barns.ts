import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { createDb } from "@/db/client.ts";
import { barnMemberships, facilityMemberships } from "@/db/schema/access.ts";
import { BARN_TYPES, barns, facilities } from "@/db/schema/core.ts";
import { writeAuditEvent } from "@/lib/audit.ts";
import { newId } from "@/lib/crypto.ts";
import {
  getBarnPermissions,
  getFacilityPermissions,
} from "@/lib/permissions.ts";
import { listUserBarns, listUserFacilities } from "@/lib/queries.ts";
import type { ApiHonoEnv } from "../types.ts";

const createFacilitySchema = z.object({
  name: z.string().trim().min(1, "Facility name is required").max(120),
  address: z.string().trim().max(300).optional().nullable(),
});

const createBarnSchema = z.object({
  name: z.string().trim().min(1, "Barn name is required").max(120),
  barnType: z.enum(BARN_TYPES).default("home"),
  address: z.string().trim().max(300).optional().nullable(),
  facilityId: z.string().trim().min(1).optional().nullable(),
  newFacilityName: z.string().trim().min(1).max(120).optional().nullable(),
});

const updateBarnSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  barnType: z.enum(BARN_TYPES).optional(),
  address: z.string().trim().max(300).optional().nullable(),
  facilityId: z.string().trim().min(1).optional().nullable(),
});

export const barnsRoutes = new Hono<ApiHonoEnv>();

barnsRoutes.get("/facilities", async (c) => {
  const user = c.get("user")!;
  const db = createDb(c.get("env").DB);
  const items = await listUserFacilities(db, user.id);
  return c.json({ facilities: items });
});

barnsRoutes.post("/facilities", async (c) => {
  const user = c.get("user")!;
  const raw = await c.req.json().catch(() => null);
  const parsed = createFacilitySchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid facility payload" },
      400,
    );
  }

  const db = createDb(c.get("env").DB);
  const now = new Date();
  const id = newId();

  await db.insert(facilities).values({
    id,
    name: parsed.data.name,
    address: parsed.data.address || null,
    createdByUserId: user.id,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(facilityMemberships).values({
    id: newId(),
    facilityId: id,
    userId: user.id,
    role: "facility_admin",
    status: "active",
    invitedByUserId: user.id,
    joinedAt: now,
    createdAt: now,
    updatedAt: now,
  });

  await writeAuditEvent(db, {
    actorUserId: user.id,
    facilityId: id,
    entityType: "facility",
    entityId: id,
    action: "create",
    after: { name: parsed.data.name, address: parsed.data.address ?? null },
  });

  return c.json(
    {
      facility: {
        id,
        name: parsed.data.name,
        address: parsed.data.address || null,
        role: "facility_admin",
      },
    },
    201,
  );
});

barnsRoutes.get("/barns", async (c) => {
  const user = c.get("user")!;
  const db = createDb(c.get("env").DB);
  const items = await listUserBarns(db, user.id);
  return c.json({ barns: items });
});

barnsRoutes.post("/barns", async (c) => {
  const user = c.get("user")!;
  const raw = await c.req.json().catch(() => null);
  const parsed = createBarnSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid barn payload" },
      400,
    );
  }

  const db = createDb(c.get("env").DB);
  const now = new Date();
  let resolvedFacilityId: string | null = parsed.data.facilityId || null;

  if (resolvedFacilityId) {
    const facPerms = await getFacilityPermissions(
      db,
      user.id,
      resolvedFacilityId,
    );
    if (!facPerms.canManageBarns) {
      return c.json(
        { error: "You do not have permission to add a barn to this facility." },
        403,
      );
    }
  } else if (parsed.data.newFacilityName) {
    resolvedFacilityId = newId();
    await db.insert(facilities).values({
      id: resolvedFacilityId,
      name: parsed.data.newFacilityName,
      address: parsed.data.address || null,
      createdByUserId: user.id,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(facilityMemberships).values({
      id: newId(),
      facilityId: resolvedFacilityId,
      userId: user.id,
      role: "facility_admin",
      status: "active",
      invitedByUserId: user.id,
      joinedAt: now,
      createdAt: now,
      updatedAt: now,
    });
  }

  const barnId = newId();
  await db.insert(barns).values({
    id: barnId,
    facilityId: resolvedFacilityId,
    name: parsed.data.name,
    barnType: parsed.data.barnType,
    address: parsed.data.address || null,
    isSample: false,
    createdByUserId: user.id,
    createdAt: now,
    updatedAt: now,
  });

  await db.insert(barnMemberships).values({
    id: newId(),
    barnId,
    userId: user.id,
    role: "barn_admin",
    horseScope: "all",
    status: "active",
    invitedByUserId: user.id,
    joinedAt: now,
    createdAt: now,
    updatedAt: now,
  });

  await writeAuditEvent(db, {
    actorUserId: user.id,
    facilityId: resolvedFacilityId,
    barnId,
    entityType: "barn",
    entityId: barnId,
    action: "create",
    after: {
      name: parsed.data.name,
      barnType: parsed.data.barnType,
      facilityId: resolvedFacilityId,
    },
  });

  return c.json(
    {
      barn: {
        id: barnId,
        name: parsed.data.name,
        barnType: parsed.data.barnType,
        address: parsed.data.address || null,
        facilityId: resolvedFacilityId,
        role: "barn_admin",
      },
    },
    201,
  );
});

barnsRoutes.patch("/barns/:barnId", async (c) => {
  const user = c.get("user")!;
  const barnId = c.req.param("barnId");
  const raw = await c.req.json().catch(() => null);
  const parsed = updateBarnSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid barn update" },
      400,
    );
  }

  const db = createDb(c.get("env").DB);
  const perms = await getBarnPermissions(db, user.id, barnId);
  if (!perms.canView) return c.json({ error: "Not found" }, 404);
  if (!perms.canManageSettings) return c.json({ error: "Forbidden" }, 403);

  if (parsed.data.facilityId) {
    const facPerms = await getFacilityPermissions(
      db,
      user.id,
      parsed.data.facilityId,
    );
    if (!facPerms.canManageBarns) {
      return c.json({ error: "Cannot link to that facility" }, 403);
    }
  }

  const [existing] = await db
    .select()
    .from(barns)
    .where(and(eq(barns.id, barnId), isNull(barns.deletedAt)))
    .limit(1);
  if (!existing) return c.json({ error: "Not found" }, 404);

  const updates = {
    ...(parsed.data.name !== undefined ? { name: parsed.data.name } : {}),
    ...(parsed.data.barnType !== undefined
      ? { barnType: parsed.data.barnType }
      : {}),
    ...(parsed.data.address !== undefined
      ? { address: parsed.data.address || null }
      : {}),
    ...(parsed.data.facilityId !== undefined
      ? { facilityId: parsed.data.facilityId || null }
      : {}),
    updatedAt: new Date(),
  };

  await db.update(barns).set(updates).where(eq(barns.id, barnId));

  await writeAuditEvent(db, {
    actorUserId: user.id,
    barnId,
    entityType: "barn",
    entityId: barnId,
    action: "update",
    before: {
      name: existing.name,
      barnType: existing.barnType,
      facilityId: existing.facilityId,
    },
    after: updates,
  });

  return c.json({ ok: true, id: barnId });
});
