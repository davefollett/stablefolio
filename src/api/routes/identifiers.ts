import { and, eq, isNull } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { createDb } from "@/db/client.ts";
import {
  horseIdentifiers,
  IDENTIFIER_TYPES,
} from "@/db/schema/security.ts";
import { writeAuditEvent } from "@/lib/audit.ts";
import {
  computeBlindIndex,
  decryptIdentifier,
  encryptIdentifier,
  newId,
} from "@/lib/crypto.ts";
import { getHorsePermissions } from "@/lib/permissions.ts";
import type { ApiHonoEnv } from "../types.ts";

const createIdentifierSchema = z.object({
  identifierType: z.enum(IDENTIFIER_TYPES),
  authorityName: z.string().trim().max(120).optional().nullable(),
  membershipTier: z.string().trim().max(60).optional().nullable(),
  value: z.string().trim().min(1, "Identifier value is required").max(120),
  notes: z.string().trim().max(500).optional().nullable(),
});

function getKeyRing(env: Env): Record<number, string | undefined> {
  return {
    1: env.IDENTIFIER_ENCRYPTION_KEY_V1,
  };
}

export const identifiersRoutes = new Hono<ApiHonoEnv>();

identifiersRoutes.get("/horses/:horseId/identifiers", async (c) => {
  const user = c.get("user")!;
  const horseId = c.req.param("horseId");
  const env = c.get("env");
  const db = createDb(env.DB);

  const perms = await getHorsePermissions(db, user.id, horseId);
  if (!perms.canView) return c.json({ error: "Not found" }, 404);
  if (!perms.canViewSensitiveIds) {
    return c.json(
      { error: "You do not have permission to view sensitive identifiers." },
      403,
    );
  }

  const keyRing = getKeyRing(env);
  if (!keyRing[1]) {
    return c.json(
      {
        error:
          "IDENTIFIER_ENCRYPTION_KEY_V1 is not configured in Worker secrets.",
      },
      503,
    );
  }

  const rows = await db
    .select()
    .from(horseIdentifiers)
    .where(
      and(
        eq(horseIdentifiers.horseId, horseId),
        isNull(horseIdentifiers.deletedAt),
      ),
    );

  const decrypted = await Promise.all(
    rows.map(async (row) => {
      const value = await decryptIdentifier(
        {
          ciphertext: row.valueCiphertext,
          iv: row.valueIv,
          keyVersion: row.keyVersion,
        },
        keyRing,
        `${horseId}:${row.identifierType}`,
      );
      return {
        id: row.id,
        identifierType: row.identifierType,
        authorityName: row.authorityName,
        membershipTier: row.membershipTier,
        value,
        notes: row.notes,
        createdAt: row.createdAt,
      };
    }),
  );

  return c.json({ identifiers: decrypted });
});

identifiersRoutes.post("/horses/:horseId/identifiers", async (c) => {
  const user = c.get("user")!;
  const horseId = c.req.param("horseId");
  const env = c.get("env");
  const db = createDb(env.DB);

  const perms = await getHorsePermissions(db, user.id, horseId);
  if (!perms.canView) return c.json({ error: "Not found" }, 404);
  if (!perms.canEditSensitiveIds) {
    return c.json(
      { error: "Only horse owners can add sensitive identifiers." },
      403,
    );
  }

  if (!env.IDENTIFIER_ENCRYPTION_KEY_V1) {
    return c.json(
      {
        error:
          "IDENTIFIER_ENCRYPTION_KEY_V1 is not configured in Worker secrets.",
      },
      503,
    );
  }

  const raw = await c.req.json().catch(() => null);
  const parsed = createIdentifierSchema.safeParse(raw);
  if (!parsed.success) {
    return c.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid identifier payload" },
      400,
    );
  }

  const { identifierType, authorityName, membershipTier, value, notes } =
    parsed.data;

  const encrypted = await encryptIdentifier(
    value,
    env.IDENTIFIER_ENCRYPTION_KEY_V1,
    1,
    `${horseId}:${identifierType}`,
  );

  const blindIndex = env.IDENTIFIER_HMAC_KEY
    ? await computeBlindIndex(value, env.IDENTIFIER_HMAC_KEY, identifierType)
    : null;

  const id = newId();
  const now = new Date();

  await db.insert(horseIdentifiers).values({
    id,
    horseId,
    identifierType,
    authorityName: authorityName || null,
    membershipTier: membershipTier || null,
    valueCiphertext: encrypted.ciphertext,
    valueIv: encrypted.iv,
    keyVersion: encrypted.keyVersion,
    valueBlindIndex: blindIndex,
    notes: notes || null,
    createdByUserId: user.id,
    createdAt: now,
    updatedAt: now,
  });

  await writeAuditEvent(db, {
    actorUserId: user.id,
    horseId,
    entityType: "horse_identifier",
    entityId: id,
    action: "create",
    after: {
      identifierType,
      authorityName: authorityName || null,
      membershipTier: membershipTier || null,
      value,
    },
  });

  return c.json(
    {
      identifier: {
        id,
        identifierType,
        authorityName: authorityName || null,
        membershipTier: membershipTier || null,
        value,
        notes: notes || null,
      },
    },
    201,
  );
});

identifiersRoutes.delete(
  "/horses/:horseId/identifiers/:identifierId",
  async (c) => {
    const user = c.get("user")!;
    const horseId = c.req.param("horseId");
    const identifierId = c.req.param("identifierId");
    const db = createDb(c.get("env").DB);

    const perms = await getHorsePermissions(db, user.id, horseId);
    if (!perms.canView) return c.json({ error: "Not found" }, 404);
    if (!perms.canEditSensitiveIds) {
      return c.json({ error: "Forbidden" }, 403);
    }

    const [existing] = await db
      .select({ id: horseIdentifiers.id, identifierType: horseIdentifiers.identifierType })
      .from(horseIdentifiers)
      .where(
        and(
          eq(horseIdentifiers.id, identifierId),
          eq(horseIdentifiers.horseId, horseId),
          isNull(horseIdentifiers.deletedAt),
        ),
      )
      .limit(1);

    if (!existing) return c.json({ error: "Not found" }, 404);

    const now = new Date();
    await db
      .update(horseIdentifiers)
      .set({ deletedAt: now, deletedByUserId: user.id, updatedAt: now })
      .where(eq(horseIdentifiers.id, identifierId));

    await writeAuditEvent(db, {
      actorUserId: user.id,
      horseId,
      entityType: "horse_identifier",
      entityId: identifierId,
      action: "soft_delete",
      before: { identifierType: existing.identifierType },
    });

    return c.json({ ok: true, id: identifierId });
  },
);
