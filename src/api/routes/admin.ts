import { count, desc, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { createDb } from "@/db/client.ts";
import {
  PRIMARY_ROLES,
  SYSTEM_ROLES,
  users,
} from "@/db/schema/auth.ts";
import { barns, facilities, horses } from "@/db/schema/core.ts";
import { auditEvents } from "@/db/schema/security.ts";
import { writeAuditEvent } from "@/lib/audit.ts";
import type { ApiHonoEnv } from "../types.ts";

const updateUserRoleSchema = z.object({
  systemRole: z.enum(SYSTEM_ROLES).optional(),
  primaryRole: z.enum(PRIMARY_ROLES).optional(),
});

export const adminRoutes = new Hono<ApiHonoEnv>();

// Strict platform-admin guard on every route under /api/v1/admin/*
adminRoutes.use("*", async (c, next) => {
  const user = c.get("user");
  if (!user || user.systemRole !== "admin") {
    return c.json({ error: "Forbidden: Platform admin access required." }, 403);
  }
  await next();
});

adminRoutes.get("/overview", async (c) => {
  const db = createDb(c.get("env").DB);

  const [[userCount], [facilityCount], [barnCount], [horseCount]] =
    await Promise.all([
      db.select({ value: count() }).from(users),
      db
        .select({ value: count() })
        .from(facilities)
        .where(isNull(facilities.deletedAt)),
      db
        .select({ value: count() })
        .from(barns)
        .where(isNull(barns.deletedAt)),
      db
        .select({ value: count() })
        .from(horses)
        .where(isNull(horses.deletedAt)),
    ]);

  return c.json({
    counts: {
      users: userCount?.value ?? 0,
      facilities: facilityCount?.value ?? 0,
      barns: barnCount?.value ?? 0,
      horses: horseCount?.value ?? 0,
    },
  });
});

adminRoutes.get("/users", async (c) => {
  const db = createDb(c.get("env").DB);
  const rows = await db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      primaryRole: users.primaryRole,
      systemRole: users.systemRole,
      managedByUserId: users.managedByUserId,
      createdAt: users.createdAt,
    })
    .from(users)
    .orderBy(desc(users.createdAt));

  return c.json({ users: rows });
});

adminRoutes.patch("/users/:userId/role", async (c) => {
  const actor = c.get("user")!;
  const targetUserId = c.req.param("userId");
  const raw = await c.req.json().catch(() => null);
  const parsed = updateUserRoleSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid role update" },
      400,
    );
  }

  if (targetUserId === actor.id && parsed.data.systemRole === "user") {
    return c.json(
      { error: "You cannot demote your own platform admin role." },
      400,
    );
  }

  const db = createDb(c.get("env").DB);
  const [existing] = await db
    .select({
      id: users.id,
      primaryRole: users.primaryRole,
      systemRole: users.systemRole,
    })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);

  if (!existing) return c.json({ error: "User not found" }, 404);

  const updates = {
    ...(parsed.data.systemRole !== undefined
      ? { systemRole: parsed.data.systemRole }
      : {}),
    ...(parsed.data.primaryRole !== undefined
      ? { primaryRole: parsed.data.primaryRole }
      : {}),
    updatedAt: new Date(),
  };

  await db.update(users).set(updates).where(eq(users.id, targetUserId));

  await writeAuditEvent(db, {
    actorUserId: actor.id,
    entityType: "user",
    entityId: targetUserId,
    action: "update",
    before: {
      primaryRole: existing.primaryRole,
      systemRole: existing.systemRole,
    },
    after: {
      primaryRole: parsed.data.primaryRole ?? existing.primaryRole,
      systemRole: parsed.data.systemRole ?? existing.systemRole,
    },
  });

  return c.json({ ok: true, id: targetUserId });
});

adminRoutes.get("/barns", async (c) => {
  const db = createDb(c.get("env").DB);
  const rows = await db
    .select({
      id: barns.id,
      name: barns.name,
      barnType: barns.barnType,
      facilityName: facilities.name,
      createdAt: barns.createdAt,
    })
    .from(barns)
    .leftJoin(facilities, eq(barns.facilityId, facilities.id))
    .where(isNull(barns.deletedAt))
    .orderBy(desc(barns.createdAt));

  return c.json({ barns: rows });
});

adminRoutes.get("/audit", async (c) => {
  const db = createDb(c.get("env").DB);
  const rows = await db
    .select({
      id: auditEvents.id,
      actorUserId: auditEvents.actorUserId,
      entityType: auditEvents.entityType,
      entityId: auditEvents.entityId,
      action: auditEvents.action,
      afterJson: auditEvents.afterJson,
      createdAt: auditEvents.createdAt,
    })
    .from(auditEvents)
    .orderBy(desc(auditEvents.createdAt))
    .limit(50);

  return c.json({ events: rows });
});
