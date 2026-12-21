import { and, desc, eq, gt, inArray, isNull, lte, or } from "drizzle-orm";
import type { AppDb } from "@/db/client.ts";
import {
  barnMembershipHorses,
  barnMemberships,
  facilityMemberships,
  horseOwnerships,
  horseShares,
} from "@/db/schema/access.ts";
import {
  barns,
  facilities,
  horseBarnPlacements,
  horses,
} from "@/db/schema/core.ts";
import {
  getHorsePermissions,
  type HorsePermissions,
} from "@/lib/permissions.ts";

export interface FacilitySummary {
  id: string;
  name: string;
  address: string | null;
  role: string;
}

export interface BarnSummary {
  id: string;
  name: string;
  barnType: string;
  address: string | null;
  facilityId: string | null;
  facilityName: string | null;
  role: string;
}

export interface AccessibleHorseSummary {
  id: string;
  barnName: string;
  registeredName: string | null;
  breed: string | null;
  sex: string | null;
  colour: string | null;
  foalYear: number | null;
  foalDate: string | null;
  heightValue: number | null;
  heightUnit: string;
  status: string;
  currentBarnId: string | null;
  currentBarnName: string | null;
  isOwner: boolean;
}

export async function listUserFacilities(
  db: AppDb,
  userId: string,
): Promise<FacilitySummary[]> {
  const rows = await db
    .select({
      id: facilities.id,
      name: facilities.name,
      address: facilities.address,
      role: facilityMemberships.role,
    })
    .from(facilityMemberships)
    .innerJoin(facilities, eq(facilityMemberships.facilityId, facilities.id))
    .where(
      and(
        eq(facilityMemberships.userId, userId),
        eq(facilityMemberships.status, "active"),
        isNull(facilities.deletedAt),
      ),
    )
    .orderBy(facilities.name);

  return rows;
}

export async function listUserBarns(
  db: AppDb,
  userId: string,
): Promise<BarnSummary[]> {
  const rows = await db
    .select({
      id: barns.id,
      name: barns.name,
      barnType: barns.barnType,
      address: barns.address,
      facilityId: barns.facilityId,
      facilityName: facilities.name,
      role: barnMemberships.role,
    })
    .from(barnMemberships)
    .innerJoin(barns, eq(barnMemberships.barnId, barns.id))
    .leftJoin(
      facilities,
      and(eq(barns.facilityId, facilities.id), isNull(facilities.deletedAt)),
    )
    .where(
      and(
        eq(barnMemberships.userId, userId),
        eq(barnMemberships.status, "active"),
        isNull(barns.deletedAt),
      ),
    )
    .orderBy(barns.name);

  return rows;
}

/**
 * Returns every non-deleted horse visible to `userId` through ownership,
 * direct horse share, or active barn membership (all or selected horses).
 */
export async function listAccessibleHorses(
  db: AppDb,
  userId: string,
  now: Date = new Date(),
): Promise<AccessibleHorseSummary[]> {
  // 1. Owned horses
  const owned = await db
    .select({ horseId: horseOwnerships.horseId })
    .from(horseOwnerships)
    .where(
      and(
        eq(horseOwnerships.userId, userId),
        lte(horseOwnerships.startsAt, now),
        or(isNull(horseOwnerships.endsAt), gt(horseOwnerships.endsAt, now)),
      ),
    );
  const ownedIds = new Set(owned.map((r) => r.horseId));

  // 2. Directly shared horses
  const shared = await db
    .select({ horseId: horseShares.horseId })
    .from(horseShares)
    .where(
      and(
        eq(horseShares.userId, userId),
        isNull(horseShares.revokedAt),
        lte(horseShares.startsAt, now),
        or(isNull(horseShares.endsAt), gt(horseShares.endsAt, now)),
      ),
    );

  // 3. Barn-scoped horses
  const memberships = await db
    .select({
      id: barnMemberships.id,
      barnId: barnMemberships.barnId,
      horseScope: barnMemberships.horseScope,
    })
    .from(barnMemberships)
    .where(
      and(
        eq(barnMemberships.userId, userId),
        eq(barnMemberships.status, "active"),
      ),
    );

  const allScopeBarnIds = memberships
    .filter((m) => m.horseScope === "all")
    .map((m) => m.barnId);
  const selectedMembershipIds = memberships
    .filter((m) => m.horseScope === "selected")
    .map((m) => m.id);

  const horseIdSet = new Set<string>([
    ...ownedIds,
    ...shared.map((r) => r.horseId),
  ]);

  if (selectedMembershipIds.length > 0) {
    const selectedRows = await db
      .select({ horseId: barnMembershipHorses.horseId })
      .from(barnMembershipHorses)
      .where(inArray(barnMembershipHorses.membershipId, selectedMembershipIds));
    for (const row of selectedRows) {
      horseIdSet.add(row.horseId);
    }
  }

  if (allScopeBarnIds.length > 0) {
    const barnHorseRows = await db
      .select({ id: horses.id })
      .from(horses)
      .where(
        and(
          inArray(horses.currentBarnId, allScopeBarnIds),
          isNull(horses.deletedAt),
        ),
      );
    for (const row of barnHorseRows) {
      horseIdSet.add(row.id);
    }
  }

  const horseIds = Array.from(horseIdSet);
  if (horseIds.length === 0) return [];

  const rows = await db
    .select({
      id: horses.id,
      barnName: horses.barnName,
      registeredName: horses.registeredName,
      breed: horses.breed,
      sex: horses.sex,
      colour: horses.colour,
      foalYear: horses.foalYear,
      foalDate: horses.foalDate,
      heightValue: horses.heightValue,
      heightUnit: horses.heightUnit,
      status: horses.status,
      currentBarnId: horses.currentBarnId,
      currentBarnName: barns.name,
    })
    .from(horses)
    .leftJoin(
      barns,
      and(eq(horses.currentBarnId, barns.id), isNull(barns.deletedAt)),
    )
    .where(and(inArray(horses.id, horseIds), isNull(horses.deletedAt)))
    .orderBy(horses.barnName);

  return rows.map((row) => ({
    ...row,
    isOwner: ownedIds.has(row.id),
  }));
}

export interface HorseDetailResult {
  horse: typeof horses.$inferSelect;
  currentBarn: {
    id: string;
    name: string;
    facilityName: string | null;
  } | null;
  placements: Array<typeof horseBarnPlacements.$inferSelect>;
  permissions: HorsePermissions;
}

export async function getHorseDetailForUser(
  db: AppDb,
  userId: string,
  horseId: string,
  now: Date = new Date(),
): Promise<HorseDetailResult | null> {
  const permissions = await getHorsePermissions(db, userId, horseId, now);
  if (!permissions.canView) return null;

  const [horse] = await db
    .select()
    .from(horses)
    .where(and(eq(horses.id, horseId), isNull(horses.deletedAt)))
    .limit(1);

  if (!horse) return null;

  let currentBarn: HorseDetailResult["currentBarn"] = null;
  if (horse.currentBarnId) {
    const [barnRow] = await db
      .select({
        id: barns.id,
        name: barns.name,
        facilityName: facilities.name,
      })
      .from(barns)
      .leftJoin(
        facilities,
        and(eq(barns.facilityId, facilities.id), isNull(facilities.deletedAt)),
      )
      .where(and(eq(barns.id, horse.currentBarnId), isNull(barns.deletedAt)))
      .limit(1);

    if (barnRow) currentBarn = barnRow;
  }

  const placements = await db
    .select()
    .from(horseBarnPlacements)
    .where(eq(horseBarnPlacements.horseId, horseId))
    .orderBy(desc(horseBarnPlacements.arrivedOn));

  return {
    horse,
    currentBarn,
    placements,
    permissions,
  };
}
