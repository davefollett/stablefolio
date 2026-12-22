import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { createApiApp } from "@/api/app.ts";
import type { SessionUser } from "@/api/types.ts";
import { horseShares } from "@/db/schema/access.ts";
import { users } from "@/db/schema/auth.ts";
import { horseIdentifiers } from "@/db/schema/security.ts";
import { resolveAuthBaseUrl } from "@/lib/auth.ts";
import { validateHorseHeight } from "@/lib/validation.ts";
import { createTestDb } from "./helpers/d1-memory.ts";

const NOW = new Date("2026-12-21T15:00:00Z");

function makeKeyBase64(fillByte: number): string {
  return btoa(String.fromCharCode(...new Uint8Array(32).fill(fillByte)));
}

function makeTestEnv(d1: D1Database): Env {
  return {
    DB: d1,
    ATTACHMENTS: {} as R2Bucket,
    BETTER_AUTH_SECRET: "test-secret-must-be-at-least-32-chars-long",
    BETTER_AUTH_URL: "http://localhost:4321",
    IDENTIFIER_ENCRYPTION_KEY_V1: makeKeyBase64(0x42),
    IDENTIFIER_HMAC_KEY: makeKeyBase64(0x99),
  } as Env;
}

describe("Stablefolio Hono /api/v1 endpoints", () => {
  it("enforces authentication on /api/v1/* while leaving /api/health public", async () => {
    const { d1 } = createTestDb();
    const app = createApiApp(makeTestEnv(d1), {
      resolveSession: async () => null,
    });

    const healthRes = await app.request("/api/health");
    expect(healthRes.status).toBe(200);
    expect(await healthRes.json()).toEqual({ ok: true, service: "stablefolio" });

    const horsesRes = await app.request("/api/v1/horses");
    expect(horsesRes.status).toBe(401);

    const barnsRes = await app.request("/api/v1/barns");
    expect(barnsRes.status).toBe(401);
  });

  it("supports facility/barn creation, horse lifecycle, barn move history, and encrypted identifiers with strict role checks", async () => {
    const { db, d1 } = createTestDb();

    const ownerUser: SessionUser = {
      id: "u-owner",
      email: "owner@example.test",
      name: "Alex Owner",
      primaryRole: "horse_owner",
      systemRole: "user",
    };
    const riderUser: SessionUser = {
      id: "u-rider",
      email: "rider@example.test",
      name: "Casey Rider",
      primaryRole: "rider",
      systemRole: "user",
    };
    const strangerUser: SessionUser = {
      id: "u-stranger",
      email: "stranger@example.test",
      name: "Morgan Stranger",
      primaryRole: "horse_owner",
      systemRole: "user",
    };

    await db.insert(users).values([
      { ...ownerUser, createdAt: NOW, updatedAt: NOW },
      { ...riderUser, createdAt: NOW, updatedAt: NOW },
      { ...strangerUser, createdAt: NOW, updatedAt: NOW },
    ]);

    const userMap = new Map<string, SessionUser>([
      [ownerUser.id, ownerUser],
      [riderUser.id, riderUser],
      [strangerUser.id, strangerUser],
    ]);

    const app = createApiApp(makeTestEnv(d1), {
      resolveSession: async (req) => {
        const id = req.headers.get("x-test-user");
        return id ? (userMap.get(id) ?? null) : null;
      },
    });

    const asUser = (userId: string) => ({
      "Content-Type": "application/json",
      "x-test-user": userId,
    });

    // 1. Create a facility and two barns (one in the facility, one standalone)
    const facRes = await app.request("/api/v1/facilities", {
      method: "POST",
      headers: asUser(ownerUser.id),
      body: JSON.stringify({ name: "Maple Ridge Equestrian" }),
    });
    expect(facRes.status).toBe(201);
    const { facility } = (await facRes.json()) as {
      facility: { id: string };
    };

    const barn1Res = await app.request("/api/v1/barns", {
      method: "POST",
      headers: asUser(ownerUser.id),
      body: JSON.stringify({
        name: "North Show Barn",
        barnType: "training",
        facilityId: facility.id,
      }),
    });
    expect(barn1Res.status).toBe(201);
    const { barn: barn1 } = (await barn1Res.json()) as { barn: { id: string } };

    const barn2Res = await app.request("/api/v1/barns", {
      method: "POST",
      headers: asUser(ownerUser.id),
      body: JSON.stringify({ name: "Home Barn", barnType: "home" }),
    });
    expect(barn2Res.status).toBe(201);
    const { barn: barn2 } = (await barn2Res.json()) as { barn: { id: string } };

    // 2. Create a horse in Barn 1
    const createHorseRes = await app.request("/api/v1/horses", {
      method: "POST",
      headers: asUser(ownerUser.id),
      body: JSON.stringify({
        barnName: "Juniper",
        registeredName: "Juniper Lane",
        breed: "Warmblood",
        sex: "mare",
        colour: "Bay",
        foalDate: "2018-04-10",
        heightValue: 16.2,
        heightUnit: "hh",
        currentBarnId: barn1.id,
      }),
    });
    expect(createHorseRes.status).toBe(201);
    const { horse } = (await createHorseRes.json()) as {
      horse: { id: string };
    };

    // 3. Move horse from Barn 1 -> Barn 2 and verify placement history
    const moveRes = await app.request(`/api/v1/horses/${horse.id}`, {
      method: "PATCH",
      headers: asUser(ownerUser.id),
      body: JSON.stringify({ currentBarnId: barn2.id }),
    });
    expect(moveRes.status).toBe(200);

    const detailRes = await app.request(`/api/v1/horses/${horse.id}`, {
      headers: asUser(ownerUser.id),
    });
    expect(detailRes.status).toBe(200);
    const detail = (await detailRes.json()) as {
      horse: { foalYear: number; currentBarnId: string };
      placements: Array<{ barnNameSnapshot: string; departedOn: string | null }>;
    };
    expect(detail.horse.foalYear).toBe(2018);
    expect(detail.horse.currentBarnId).toBe(barn2.id);
    expect(detail.placements).toHaveLength(2);

    // 4. Add an encrypted USEF identifier — plaintext must NOT exist in D1
    const addIdRes = await app.request(
      `/api/v1/horses/${horse.id}/identifiers`,
      {
        method: "POST",
        headers: asUser(ownerUser.id),
        body: JSON.stringify({
          identifierType: "usef",
          authorityName: "USEF",
          membershipTier: "Life",
          value: "5550987",
        }),
      },
    );
    expect(addIdRes.status).toBe(201);

    const rawRows = await db
      .select()
      .from(horseIdentifiers)
      .where(eq(horseIdentifiers.horseId, horse.id));
    expect(rawRows).toHaveLength(1);
    expect(rawRows[0]!.valueCiphertext).not.toContain("5550987");

    // Owner decrypts cleanly
    const ownerIdsRes = await app.request(
      `/api/v1/horses/${horse.id}/identifiers`,
      { headers: asUser(ownerUser.id) },
    );
    expect(ownerIdsRes.status).toBe(200);
    const ownerIds = (await ownerIdsRes.json()) as {
      identifiers: Array<{ value: string }>;
    };
    expect(ownerIds.identifiers[0]?.value).toBe("5550987");

    // 5. Grant a rider share (without sensitive ID override) -> can view horse, 403 on IDs
    await db.insert(horseShares).values({
      id: "share-1",
      horseId: horse.id,
      userId: riderUser.id,
      role: "rider",
      startsAt: new Date(NOW.getTime() - 1000),
      grantedByUserId: ownerUser.id,
      createdAt: NOW,
      updatedAt: NOW,
    });

    const riderHorseRes = await app.request(`/api/v1/horses/${horse.id}`, {
      headers: asUser(riderUser.id),
    });
    expect(riderHorseRes.status).toBe(200);

    const riderIdsRes = await app.request(
      `/api/v1/horses/${horse.id}/identifiers`,
      { headers: asUser(riderUser.id) },
    );
    expect(riderIdsRes.status).toBe(403);

    // Stranger gets 404 (no existence leak)
    const strangerRes = await app.request(`/api/v1/horses/${horse.id}`, {
      headers: asUser(strangerUser.id),
    });
    expect(strangerRes.status).toBe(404);

    // 6. Soft-delete and restore horse (owner-only)
    const riderDelRes = await app.request(`/api/v1/horses/${horse.id}`, {
      method: "DELETE",
      headers: asUser(riderUser.id),
    });
    expect(riderDelRes.status).toBe(403);

    const ownerDelRes = await app.request(`/api/v1/horses/${horse.id}`, {
      method: "DELETE",
      headers: asUser(ownerUser.id),
    });
    expect(ownerDelRes.status).toBe(200);

    expect(
      (
        await app.request(`/api/v1/horses/${horse.id}`, {
          headers: asUser(ownerUser.id),
        })
      ).status,
    ).toBe(404);

    const restoreRes = await app.request(
      `/api/v1/horses/${horse.id}/restore`,
      {
        method: "POST",
        headers: asUser(ownerUser.id),
      },
    );
    expect(restoreRes.status).toBe(200);

    expect(
      (
        await app.request(`/api/v1/horses/${horse.id}`, {
          headers: asUser(ownerUser.id),
        })
      ).status,
    ).toBe(200);
  });

  it("enforces strict platform admin authorization on /api/v1/admin/*", async () => {
    const { db, d1 } = createTestDb();

    const adminUser: SessionUser = {
      id: "u-admin",
      email: "admin@example.test",
      name: "Site Admin",
      primaryRole: "horse_owner",
      systemRole: "admin",
    };
    const regularUser: SessionUser = {
      id: "u-regular",
      email: "regular@example.test",
      name: "Regular User",
      primaryRole: "barn_owner",
      systemRole: "user",
    };

    await db.insert(users).values([
      { ...adminUser, createdAt: NOW, updatedAt: NOW },
      { ...regularUser, createdAt: NOW, updatedAt: NOW },
    ]);

    const userMap = new Map<string, SessionUser>([
      [adminUser.id, adminUser],
      [regularUser.id, regularUser],
    ]);

    const app = createApiApp(makeTestEnv(d1), {
      resolveSession: async (req) => {
        const id = req.headers.get("x-test-user");
        return id ? (userMap.get(id) ?? null) : null;
      },
    });

    // Regular user is strictly blocked from admin endpoints
    expect(
      (
        await app.request("/api/v1/admin/overview", {
          headers: { "x-test-user": regularUser.id },
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await app.request("/api/v1/admin/users", {
          headers: { "x-test-user": regularUser.id },
        })
      ).status,
    ).toBe(403);

    // Platform admin can read overview and promote another user
    const overviewRes = await app.request("/api/v1/admin/overview", {
      headers: { "x-test-user": adminUser.id },
    });
    expect(overviewRes.status).toBe(200);
    const overview = (await overviewRes.json()) as {
      counts: { users: number };
    };
    expect(overview.counts.users).toBe(2);

    const promoteRes = await app.request(
      `/api/v1/admin/users/${regularUser.id}/role`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-test-user": adminUser.id,
        },
        body: JSON.stringify({ systemRole: "admin" }),
      },
    );
    expect(promoteRes.status).toBe(200);

    // Admin cannot demote themselves
    const selfDemoteRes = await app.request(
      `/api/v1/admin/users/${adminUser.id}/role`,
      {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "x-test-user": adminUser.id,
        },
        body: JSON.stringify({ systemRole: "user" }),
      },
    );
    expect(selfDemoteRes.status).toBe(400);
  });

  it("validates hands (hh) height fractions strictly to .0-.3 in both helper and API", async () => {
    expect(validateHorseHeight(16.0, "hh")).toBeNull();
    expect(validateHorseHeight(16.1, "hh")).toBeNull();
    expect(validateHorseHeight(16.2, "hh")).toBeNull();
    expect(validateHorseHeight(16.3, "hh")).toBeNull();
    expect(validateHorseHeight(16.4, "hh")).not.toBeNull();
    expect(validateHorseHeight(16.6, "hh")).not.toBeNull();
    expect(validateHorseHeight(165.6, "cm")).toBeNull();

    const { db, d1 } = createTestDb();
    const owner: SessionUser = {
      id: "u-h",
      email: "h@example.test",
      name: "Owner",
      primaryRole: "horse_owner",
      systemRole: "user",
    };
    await db.insert(users).values({ ...owner, createdAt: NOW, updatedAt: NOW });

    const app = createApiApp(makeTestEnv(d1), {
      resolveSession: async () => owner,
    });

    const badRes = await app.request("/api/v1/horses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        barnName: "Tall Horse",
        heightValue: 16.6,
        heightUnit: "hh",
      }),
    });
    expect(badRes.status).toBe(400);

    const goodRes = await app.request("/api/v1/horses", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        barnName: "Tall Horse",
        heightValue: 16.3,
        heightUnit: "hh",
      }),
    });
    expect(goodRes.status).toBe(201);
  });

  it("resolves Better Auth baseURL safely across dev, preview, and production", () => {
    const preview = resolveAuthBaseUrl(
      { BETTER_AUTH_URL: "", APP_ENV: "preview" },
      "https://feat-test-stablefolio.example.workers.dev/login",
    );
    expect(preview.baseURL).toBe(
      "https://feat-test-stablefolio.example.workers.dev",
    );
    expect(preview.trustedOrigins).toContain("https://*.workers.dev");

    // Arbitrary spoofed host must NEVER be trusted
    const spoofed = resolveAuthBaseUrl(
      { BETTER_AUTH_URL: "", APP_ENV: "preview" },
      "https://evil.example.com/login",
    );
    expect(spoofed.baseURL).toBe("http://localhost:4321");

    // Production with explicit custom domain locks trustedOrigins strictly
    const prod = resolveAuthBaseUrl(
      { BETTER_AUTH_URL: "https://app.stablefolio.com", APP_ENV: "production" },
      "https://evil.example.com/login",
    );
    expect(prod.baseURL).toBe("https://app.stablefolio.com");
    expect(prod.trustedOrigins).toEqual(["https://app.stablefolio.com"]);
  });
});
