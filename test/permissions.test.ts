import { eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import {
  barnMembershipHorses,
  barnMemberships,
  facilityMemberships,
  horseOwnerships,
  horseShares,
} from "@/db/schema/access.ts";
import { users } from "@/db/schema/auth.ts";
import { barns, facilities, horses } from "@/db/schema/core.ts";
import { auditEvents } from "@/db/schema/security.ts";
import { writeAuditEvent } from "@/lib/audit.ts";
import {
  canManageMinorAccount,
  getBarnPermissions,
  getFacilityPermissions,
  getHorsePermissions,
} from "@/lib/permissions.ts";
import { createTestDb } from "./helpers/d1-memory.ts";

const NOW = new Date("2026-12-20T12:00:00Z");

describe("Stablefolio core access, facility/barn isolation, and audit", () => {
  it("supports parent owner + two minor riders with separate logins and granular overrides", async () => {
    const { db } = createTestDb();

    // Synthetic family fixture (no real user/horse data)
    await db.insert(users).values([
      {
        id: "parent-1",
        name: "Sarah Morgan",
        email: "sarah@example.test",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "minor-1",
        name: "Maya Morgan",
        email: "maya@example.test",
        managedByUserId: "parent-1",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "minor-2",
        name: "Chloe Morgan",
        email: "chloe@example.test",
        managedByUserId: "parent-1",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);

    await db.insert(barns).values({
      id: "barn-home",
      name: "Morgan Family Barn",
      barnType: "home",
      createdByUserId: "parent-1",
      createdAt: NOW,
      updatedAt: NOW,
    });

    await db.insert(horses).values([
      {
        id: "horse-juniper",
        currentBarnId: "barn-home",
        barnName: "Juniper",
        createdByUserId: "parent-1",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "horse-moose",
        currentBarnId: "barn-home",
        barnName: "Moose",
        createdByUserId: "parent-1",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);

    // Parent owns both horses
    await db.insert(horseOwnerships).values([
      {
        id: "own-1",
        horseId: "horse-juniper",
        userId: "parent-1",
        shareBps: 10000,
        isPrimaryOwner: true,
        startsAt: NOW,
        createdByUserId: "parent-1",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "own-2",
        horseId: "horse-moose",
        userId: "parent-1",
        shareBps: 10000,
        isPrimaryOwner: true,
        startsAt: NOW,
        createdByUserId: "parent-1",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);

    // Maya rides Juniper (with override allowing USEF/sensitive ID view at shows); Chloe rides Moose
    await db.insert(horseShares).values([
      {
        id: "share-maya",
        horseId: "horse-juniper",
        userId: "minor-1",
        role: "rider",
        permissionsJson: { canViewSensitiveIds: true },
        startsAt: NOW,
        grantedByUserId: "parent-1",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "share-chloe",
        horseId: "horse-moose",
        userId: "minor-2",
        role: "rider",
        startsAt: NOW,
        grantedByUserId: "parent-1",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);

    // Barn membership scoped to each rider's horse so they see barn calendar/meds only for their horse
    await db.insert(barnMemberships).values([
      {
        id: "bm-maya",
        barnId: "barn-home",
        userId: "minor-1",
        role: "rider",
        horseScope: "selected",
        joinedAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "bm-chloe",
        barnId: "barn-home",
        userId: "minor-2",
        role: "rider",
        horseScope: "selected",
        joinedAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);
    await db.insert(barnMembershipHorses).values([
      { membershipId: "bm-maya", horseId: "horse-juniper", createdAt: NOW },
      { membershipId: "bm-chloe", horseId: "horse-moose", createdAt: NOW },
    ]);

    // Parent has full access to both horses & manages both minor accounts
    expect(await canManageMinorAccount(db, "parent-1", "minor-1")).toBe(true);
    expect(await canManageMinorAccount(db, "parent-1", "minor-2")).toBe(true);
    expect(await canManageMinorAccount(db, "minor-1", "minor-2")).toBe(false);

    const parentJuniper = await getHorsePermissions(
      db,
      "parent-1",
      "horse-juniper",
      NOW,
    );
    expect(parentJuniper.isOwner).toBe(true);
    expect(parentJuniper.canViewCosts).toBe(true);
    expect(parentJuniper.canViewSensitiveIds).toBe(true);
    expect(parentJuniper.canTransferOrDelete).toBe(true);

    // Maya has rider access + sensitive ID override on Juniper, no costs, no owner rights, no access to Moose
    const mayaJuniper = await getHorsePermissions(
      db,
      "minor-1",
      "horse-juniper",
      NOW,
    );
    expect(mayaJuniper.canView).toBe(true);
    expect(mayaJuniper.canAddResults).toBe(true);
    expect(mayaJuniper.canLogStats).toBe(true);
    expect(mayaJuniper.canViewSensitiveIds).toBe(true);
    expect(mayaJuniper.canViewCosts).toBe(false);
    expect(mayaJuniper.isOwner).toBe(false);
    expect(mayaJuniper.canTransferOrDelete).toBe(false);

    const mayaMoose = await getHorsePermissions(
      db,
      "minor-1",
      "horse-moose",
      NOW,
    );
    expect(mayaMoose.canView).toBe(false);

    // Chloe sees Moose without sensitive IDs or costs
    const chloeMoose = await getHorsePermissions(
      db,
      "minor-2",
      "horse-moose",
      NOW,
    );
    expect(chloeMoose.canView).toBe(true);
    expect(chloeMoose.canViewSensitiveIds).toBe(false);
    expect(chloeMoose.canViewCosts).toBe(false);
  });

  it("isolates multiple barns under a shared facility and revokes barn access when a horse moves", async () => {
    const { db } = createTestDb();

    await db.insert(users).values([
      {
        id: "owner-1",
        name: "Alex Owner",
        email: "alex@example.test",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "co-owner-1",
        name: "Jordan CoOwner",
        email: "jordan@example.test",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "facility-mgr",
        name: "Pat Facility",
        email: "pat@example.test",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "trainer-a",
        name: "Sam Trainer A",
        email: "sama@example.test",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "trainer-b",
        name: "Taylor Trainer B",
        email: "taylorb@example.test",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "lease-rider",
        name: "Casey Lease",
        email: "casey@example.test",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);

    await db.insert(facilities).values({
      id: "fac-1",
      name: "Cedar Hollow Equestrian Center",
      address: "100 Main Rd",
      createdByUserId: "facility-mgr",
      createdAt: NOW,
      updatedAt: NOW,
    });

    await db.insert(facilityMemberships).values({
      id: "fm-1",
      facilityId: "fac-1",
      userId: "facility-mgr",
      role: "facility_manager",
      joinedAt: NOW,
      createdAt: NOW,
      updatedAt: NOW,
    });

    // Two independent trainer barns operating inside the same facility
    await db.insert(barns).values([
      {
        id: "barn-a",
        facilityId: "fac-1",
        name: "North Show Barn",
        barnType: "training",
        createdByUserId: "trainer-a",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "barn-b",
        facilityId: "fac-1",
        name: "South Training Barn",
        barnType: "training",
        createdByUserId: "trainer-b",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);

    await db.insert(barnMemberships).values([
      {
        id: "bm-ta",
        barnId: "barn-a",
        userId: "trainer-a",
        role: "trainer",
        horseScope: "all",
        joinedAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "bm-tb",
        barnId: "barn-b",
        userId: "trainer-b",
        role: "trainer",
        horseScope: "all",
        joinedAt: NOW,
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);

    await db.insert(horses).values({
      id: "horse-pip",
      currentBarnId: "barn-a",
      barnName: "Pip",
      createdByUserId: "owner-1",
      createdAt: NOW,
      updatedAt: NOW,
    });

    // Co-owners 50/50 + lease rider
    await db.insert(horseOwnerships).values([
      {
        id: "own-a",
        horseId: "horse-pip",
        userId: "owner-1",
        shareBps: 5000,
        isPrimaryOwner: true,
        startsAt: NOW,
        createdByUserId: "owner-1",
        createdAt: NOW,
        updatedAt: NOW,
      },
      {
        id: "own-b",
        horseId: "horse-pip",
        userId: "co-owner-1",
        shareBps: 5000,
        isPrimaryOwner: false,
        startsAt: NOW,
        createdByUserId: "owner-1",
        createdAt: NOW,
        updatedAt: NOW,
      },
    ]);

    await db.insert(horseShares).values({
      id: "share-lease",
      horseId: "horse-pip",
      userId: "lease-rider",
      role: "lease_rider",
      startsAt: NOW,
      grantedByUserId: "owner-1",
      createdAt: NOW,
      updatedAt: NOW,
    });

    // Facility manager can manage facility, but does NOT automatically see Barn A's horse
    const facPerms = await getFacilityPermissions(db, "facility-mgr", "fac-1");
    expect(facPerms.canManageBarns).toBe(true);
    expect(
      (await getHorsePermissions(db, "facility-mgr", "horse-pip", NOW)).canView,
    ).toBe(false);

    // Trainer A sees Pip (without costs or sensitive IDs); Trainer B in the other barn does NOT
    const taPerms = await getHorsePermissions(db, "trainer-a", "horse-pip", NOW);
    expect(taPerms.canView).toBe(true);
    expect(taPerms.canEditShows).toBe(true);
    expect(taPerms.canViewCosts).toBe(false);
    expect(taPerms.canViewSensitiveIds).toBe(false);

    const tbPermsBefore = await getHorsePermissions(
      db,
      "trainer-b",
      "horse-pip",
      NOW,
    );
    expect(tbPermsBefore.canView).toBe(false);

    // Lease rider has rider access only, never owner rights
    const leasePerms = await getHorsePermissions(
      db,
      "lease-rider",
      "horse-pip",
      NOW,
    );
    expect(leasePerms.canView).toBe(true);
    expect(leasePerms.isOwner).toBe(false);
    expect(leasePerms.canManageSharing).toBe(false);
    expect(leasePerms.canTransferOrDelete).toBe(false);

    // Move Pip from Barn A to Barn B
    await db
      .update(horses)
      .set({ currentBarnId: "barn-b", updatedAt: NOW })
      .where(eq(horses.id, "horse-pip"));

    // Trainer A loses access automatically; Trainer B gains access; Co-owner keeps full access
    expect(
      (await getHorsePermissions(db, "trainer-a", "horse-pip", NOW)).canView,
    ).toBe(false);
    expect(
      (await getHorsePermissions(db, "trainer-b", "horse-pip", NOW)).canView,
    ).toBe(true);
    expect(
      (await getHorsePermissions(db, "co-owner-1", "horse-pip", NOW)).isOwner,
    ).toBe(true);

    const barnBPerms = await getBarnPermissions(db, "trainer-b", "barn-b");
    expect(barnBPerms.canManageCalendar).toBe(true);
    expect(barnBPerms.canManageSettings).toBe(false);
  });

  it("redacts sensitive fields in append-only audit events", async () => {
    const { db } = createTestDb();
    await db.insert(users).values({
      id: "actor-1",
      name: "Alex",
      email: "alex@example.test",
      createdAt: NOW,
      updatedAt: NOW,
    });

    const eventId = await writeAuditEvent(db, {
      actorUserId: "actor-1",
      entityType: "horse_identifier",
      entityId: "id-1",
      action: "create",
      after: {
        identifierType: "microchip",
        value: "985112000123456",
        valueCiphertext: "secret-cipher",
        valueIv: "secret-iv",
      },
    });

    const [row] = await db
      .select()
      .from(auditEvents)
      .where(eq(auditEvents.id, eventId));

    expect(row).toBeDefined();
    expect(row!.afterJson).not.toContain("985112000123456");
    expect(row!.afterJson).not.toContain("secret-cipher");
    expect(row!.afterJson).toContain("[REDACTED]");
  });
});
