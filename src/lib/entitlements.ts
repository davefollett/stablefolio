/**
 * Billing / owner entitlement placeholder.
 * Stripe integration is intentionally deferred until core features are built.
 * When Stripe is added, wire subscription checks into this single boundary.
 */
export async function canManageOwnedHorses(_userId: string): Promise<boolean> {
  return true;
}
