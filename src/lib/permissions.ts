import { and, eq, gt, isNull, lte, or } from "drizzle-orm";
import type { AppDb } from "@/db/client.ts";
import {
  barnMembershipHorses,
  barnMemberships,
  facilityMemberships,
  horseOwnerships,
  horseShares,
  type BarnRole,
  type FacilityRole,
  type HorseShareRole,
  type PermissionOverrides,
} from "@/db/schema/access.ts";
import { users } from "@/db/schema/auth.ts";
import { barns, facilities, horses } from "@/db/schema/core.ts";

export interface HorsePermissions {
  canView: boolean;
  isOwner: boolean;
  canEditProfile: boolean;
  canViewSensitiveIds: boolean;
  canEditSensitiveIds: boolean;
  canViewCosts: boolean;
  canEditCosts: boolean;
  canAddHealth: boolean;
  canEditHealth: boolean;
  canEditCare: boolean;
  canLogStats: boolean;
  canEditGear: boolean;
  canEditMeds: boolean;
  canEditShows: boolean;
  canAddResults: boolean;
  canManageSharing: boolean;
  canTransferOrDelete: boolean;
  historyVisibleFrom: Date | null;
}

export const NO_HORSE_PERMISSIONS: HorsePermissions = {
  canView: false,
  isOwner: false,
  canEditProfile: false,
  canViewSensitiveIds: false,
  canEditSensitiveIds: false,
  canViewCosts: false,
  canEditCosts: false,
  canAddHealth: false,
  canEditHealth: false,
  canEditCare: false,
  canLogStats: false,
  canEditGear: false,
  canEditMeds: false,
  canEditShows: false,
  canAddResults: false,
  canManageSharing: false,
  canTransferOrDelete: false,
  historyVisibleFrom: null,
};

const OWNER_HORSE_PERMISSIONS: HorsePermissions = {
  canView: true,
  isOwner: true,
  canEditProfile: true,
  canViewSensitiveIds: true,
  canEditSensitiveIds: true,
  canViewCosts: true,
  canEditCosts: true,
  canAddHealth: true,
  canEditHealth: true,
  canEditCare: true,
  canLogStats: true,
  canEditGear: true,
  canEditMeds: true,
  canEditShows: true,
  canAddResults: true,
  canManageSharing: true,
  canTransferOrDelete: true,
  historyVisibleFrom: null,
};

function presetForBarnRole(role: BarnRole): HorsePermissions {
  switch (role) {
    case "barn_admin":
      return {
        ...NO_HORSE_PERMISSIONS,
        canView: true,
        canViewSensitiveIds: true,
        canEditGear: true,
        canEditMeds: true,
      };
    case "barn_manager":
      return {
        ...NO_HORSE_PERMISSIONS,
        canView: true,
        canAddHealth: true,
        canEditCare: true,
        canLogStats: true,
        canEditGear: true,
        canEditMeds: true,
      };
    case "trainer":
      return {
        ...NO_HORSE_PERMISSIONS,
        canView: true,
        canAddHealth: true,
        canEditCare: true,
        canLogStats: true,
        canEditShows: true,
        canAddResults: true,
      };
    case "rider":
      return {
        ...NO_HORSE_PERMISSIONS,
        canView: true,
        canLogStats: true,
        canAddResults: true,
      };
    case "provider":
      return {
        ...NO_HORSE_PERMISSIONS,
        canView: true,
        canAddHealth: true,
        canLogStats: true,
      };
    case "owner_member":
    case "viewer":
      return {
        ...NO_HORSE_PERMISSIONS,
        canView: true,
      };
  }
}

function presetForShareRole(role: HorseShareRole): HorsePermissions {
  switch (role) {
    case "lease_rider":
    case "rider":
      return {
        ...NO_HORSE_PERMISSIONS,
        canView: true,
        canLogStats: true,
        canAddResults: true,
      };
    case "trainer":
      return {
        ...NO_HORSE_PERMISSIONS,
        canView: true,
        canAddHealth: true,
        canEditCare: true,
        canLogStats: true,
        canEditShows: true,
        canAddResults: true,
      };
    case "provider":
      return {
        ...NO_HORSE_PERMISSIONS,
        canView: true,
        canAddHealth: true,
        canLogStats: true,
      };
    case "viewer":
      return {
        ...NO_HORSE_PERMISSIONS,
        canView: true,
      };
  }
}

/**
 * Applies optional per-membership or per-share overrides to a non-owner role preset.
 * Owner-only rights (isOwner, canManageSharing, canTransferOrDelete, canEditSensitiveIds)
 * can never be elevated via overrides.
 */
function applyOverrides(
  base: HorsePermissions,
  overrides: PermissionOverrides | null | undefined,
): HorsePermissions {
  if (!overrides) return base;
  return {
    ...base,
    canViewCosts: overrides.canViewCosts ?? base.canViewCosts,
    canViewSensitiveIds:
      overrides.canViewSensitiveIds ?? base.canViewSensitiveIds,
    canAddHealth: overrides.canAddHealth ?? base.canAddHealth,
    canEditHealth: overrides.canEditHealth ?? base.canEditHealth,
    canEditGear: overrides.canEditGear ?? base.canEditGear,
    canEditMeds: overrides.canEditMeds ?? base.canEditMeds,
    canEditShows: overrides.canEditShows ?? base.canEditShows,
    canAddResults: overrides.canAddResults ?? base.canAddResults,
    canLogStats: overrides.canLogStats ?? base.canLogStats,
  };
}

function mergePermissions(
  a: HorsePermissions,
  b: HorsePermissions,
): HorsePermissions {
  return {
    canView: a.canView || b.canView,
    isOwner: a.isOwner || b.isOwner,
    canEditProfile: a.canEditProfile || b.canEditProfile,
    canViewSensitiveIds: a.canViewSensitiveIds || b.canViewSensitiveIds,
    canEditSensitiveIds: a.canEditSensitiveIds || b.canEditSensitiveIds,
    canViewCosts: a.canViewCosts || b.canViewCosts,
    canEditCosts: a.canEditCosts || b.canEditCosts,
    canAddHealth: a.canAddHealth || b.canAddHealth,
    canEditHealth: a.canEditHealth || b.canEditHealth,
    canEditCare: a.canEditCare || b.canEditCare,
    canLogStats: a.canLogStats || b.canLogStats,
    canEditGear: a.canEditGear || b.canEditGear,
    canEditMeds: a.canEditMeds || b.canEditMeds,
    canEditShows: a.canEditShows || b.canEditShows,
    canAddResults: a.canAddResults || b.canAddResults,
    canManageSharing: a.canManageSharing || b.canManageSharing,
    canTransferOrDelete: a.canTransferOrDelete || b.canTransferOrDelete,
    historyVisibleFrom: a.historyVisibleFrom ?? b.historyVisibleFrom,
  };
}

/**
 * Resolves effective horse permissions for `userId` in the API layer.
 * Enforces:
 * - Active horse_ownerships -> full owner rights (follows horse across barns).
 * - Active horse_shares -> direct per-horse rights (leases, minor riders, buyers, providers).
 * - Active barn_memberships -> access only while horse is placed in that barn and in scope.
 * - Facility memberships do NOT automatically expose horses in child barns.
 */
export async function getHorsePermissions(
  db: AppDb,
  userId: string,
  horseId: string,
  now: Date = new Date(),
): Promise<HorsePermissions> {
  const [horse] = await db
    .select({
      id: horses.id,
      currentBarnId: horses.currentBarnId,
    })
    .from(horses)
    .where(and(eq(horses.id, horseId), isNull(horses.deletedAt)))
    .limit(1);

  if (!horse) return { ...NO_HORSE_PERMISSIONS };

  // 1. Active ownership (highest privilege; travels with the horse regardless of barn)
  const [ownership] = await db
    .select({
      id: horseOwnerships.id,
      historyVisibleFrom: horseOwnerships.historyVisibleFrom,
    })
    .from(horseOwnerships)
    .where(
      and(
        eq(horseOwnerships.horseId, horseId),
        eq(horseOwnerships.userId, userId),
        lte(horseOwnerships.startsAt, now),
        or(isNull(horseOwnerships.endsAt), gt(horseOwnerships.endsAt, now)),
      ),
    )
    .limit(1);

  if (ownership) {
    return {
      ...OWNER_HORSE_PERMISSIONS,
      historyVisibleFrom: ownership.historyVisibleFrom ?? null,
    };
  }

  let effective: HorsePermissions = { ...NO_HORSE_PERMISSIONS };

  // 2. Direct per-horse share (lease riders, minor riders, buyers, off-barn vets/trainers)
  const [share] = await db
    .select({
      role: horseShares.role,
      permissionsJson: horseShares.permissionsJson,
    })
    .from(horseShares)
    .where(
      and(
        eq(horseShares.horseId, horseId),
        eq(horseShares.userId, userId),
        isNull(horseShares.revokedAt),
        lte(horseShares.startsAt, now),
        or(isNull(horseShares.endsAt), gt(horseShares.endsAt, now)),
      ),
    )
    .limit(1);

  if (share) {
    effective = mergePermissions(
      effective,
      applyOverrides(presetForShareRole(share.role), share.permissionsJson),
    );
  }

  // 3. Barn membership (applies only while horse is currently placed at that barn)
  if (horse.currentBarnId) {
    const [membership] = await db
      .select({
        id: barnMemberships.id,
        role: barnMemberships.role,
        horseScope: barnMemberships.horseScope,
        permissionsJson: barnMemberships.permissionsJson,
      })
      .from(barnMemberships)
      .where(
        and(
          eq(barnMemberships.barnId, horse.currentBarnId),
          eq(barnMemberships.userId, userId),
          eq(barnMemberships.status, "active"),
        ),
      )
      .limit(1);

    if (membership) {
      let inScope = membership.horseScope === "all";
      if (!inScope) {
        const [scoped] = await db
          .select({ horseId: barnMembershipHorses.horseId })
          .from(barnMembershipHorses)
          .where(
            and(
              eq(barnMembershipHorses.membershipId, membership.id),
              eq(barnMembershipHorses.horseId, horseId),
            ),
          )
          .limit(1);
        inScope = Boolean(scoped);
      }

      if (inScope) {
        effective = mergePermissions(
          effective,
          applyOverrides(
            presetForBarnRole(membership.role),
            membership.permissionsJson,
          ),
        );
      }
    }
  }

  return effective;
}

export interface BarnPermissions {
  canView: boolean;
  role: BarnRole | null;
  canManageSettings: boolean;
  canInviteMembers: boolean;
  canManageCalendar: boolean;
  canManageInventory: boolean;
  canManageMeds: boolean;
  canManageContacts: boolean;
}

export async function getBarnPermissions(
  db: AppDb,
  userId: string,
  barnId: string,
): Promise<BarnPermissions> {
  const [barn] = await db
    .select({ id: barns.id })
    .from(barns)
    .where(and(eq(barns.id, barnId), isNull(barns.deletedAt)))
    .limit(1);

  if (!barn) {
    return {
      canView: false,
      role: null,
      canManageSettings: false,
      canInviteMembers: false,
      canManageCalendar: false,
      canManageInventory: false,
      canManageMeds: false,
      canManageContacts: false,
    };
  }

  const [membership] = await db
    .select({
      role: barnMemberships.role,
      permissionsJson: barnMemberships.permissionsJson,
    })
    .from(barnMemberships)
    .where(
      and(
        eq(barnMemberships.barnId, barnId),
        eq(barnMemberships.userId, userId),
        eq(barnMemberships.status, "active"),
      ),
    )
    .limit(1);

  if (!membership) {
    return {
      canView: false,
      role: null,
      canManageSettings: false,
      canInviteMembers: false,
      canManageCalendar: false,
      canManageInventory: false,
      canManageMeds: false,
      canManageContacts: false,
    };
  }

  const r = membership.role;
  const ov = membership.permissionsJson;
  return {
    canView: true,
    role: r,
    canManageSettings: r === "barn_admin",
    canInviteMembers: r === "barn_admin" || r === "barn_manager",
    canManageCalendar:
      ov?.canManageCalendar ??
      (r === "barn_admin" ||
        r === "barn_manager" ||
        r === "trainer" ||
        r === "owner_member"),
    canManageInventory:
      ov?.canEditGear ??
      (r === "barn_admin" || r === "barn_manager" || r === "owner_member"),
    canManageMeds:
      ov?.canEditMeds ??
      (r === "barn_admin" || r === "barn_manager" || r === "owner_member"),
    canManageContacts:
      r === "barn_admin" || r === "barn_manager" || r === "owner_member",
  };
}

export interface FacilityPermissions {
  canView: boolean;
  role: FacilityRole | null;
  canManageSettings: boolean;
  canManageBarns: boolean;
}

export async function getFacilityPermissions(
  db: AppDb,
  userId: string,
  facilityId: string,
): Promise<FacilityPermissions> {
  const [facility] = await db
    .select({ id: facilities.id })
    .from(facilities)
    .where(and(eq(facilities.id, facilityId), isNull(facilities.deletedAt)))
    .limit(1);

  if (!facility) {
    return {
      canView: false,
      role: null,
      canManageSettings: false,
      canManageBarns: false,
    };
  }

  const [membership] = await db
    .select({ role: facilityMemberships.role })
    .from(facilityMemberships)
    .where(
      and(
        eq(facilityMemberships.facilityId, facilityId),
        eq(facilityMemberships.userId, userId),
        eq(facilityMemberships.status, "active"),
      ),
    )
    .limit(1);

  if (!membership) {
    return {
      canView: false,
      role: null,
      canManageSettings: false,
      canManageBarns: false,
    };
  }

  return {
    canView: true,
    role: membership.role,
    canManageSettings: membership.role === "facility_admin",
    canManageBarns:
      membership.role === "facility_admin" ||
      membership.role === "facility_manager",
  };
}

/**
 * Checks whether `actorUserId` is the managing parent/guardian of `targetUserId`.
 */
export async function canManageMinorAccount(
  db: AppDb,
  actorUserId: string,
  targetUserId: string,
): Promise<boolean> {
  const [target] = await db
    .select({ managedByUserId: users.managedByUserId })
    .from(users)
    .where(eq(users.id, targetUserId))
    .limit(1);

  return Boolean(target && target.managedByUserId === actorUserId);
}
