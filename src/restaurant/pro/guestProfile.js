/**
 * Guest profile visibility.
 * Recorded facts and inferred order patterns stay separate.
 * Waiters do not receive management notes, complaints, or spend.
 */

const WAITER_RECORDED = ["dietary", "allergies", "seatingPreference", "vip"];
const MANAGEMENT_ROLES = new Set(["manager", "administrator", "host"]);

export function visibleGuestProfile(profile, role) {
  if (!profile) return { ok: false, reason: "guest_not_recorded" };
  if (role === "guest" || !role) return { ok: false, reason: "guest_profile_restricted" };
  const recorded = profile.recorded || {};
  const visible = {};
  WAITER_RECORDED.forEach((key) => {
    if (recorded[key] != null && recorded[key] !== "") visible[key] = recorded[key];
  });
  const management = MANAGEMENT_ROLES.has(role);
  if (management) {
    ["notes", "complaints", "managementNotes", "birthday", "anniversary", "communication"].forEach((key) => {
      if (recorded[key] != null && recorded[key] !== "") visible[key] = recorded[key];
    });
  }
  const visits = Array.isArray(profile.visits) ? profile.visits.length : null;
  return {
    ok: true,
    profile: {
      id: profile.id,
      name: profile.name,
      recorded: visible,
      inferred: {
        favoriteDishes: profile.inferred?.favoriteDishes || [],
        label: "inferred_from_orders",
      },
      visitCount: management ? visits : null,
      spendMinor: management && Number.isInteger(profile.spendMinor) ? profile.spendMinor : null,
      spendStatus: management && !Number.isInteger(profile.spendMinor) ? "not_recorded" : null,
    },
  };
}

export function mergeGuestProfiles({ keeper, duplicate, actorRole }) {
  if (!MANAGEMENT_ROLES.has(actorRole) || actorRole === "host") {
    return { ok: false, reason: "merge_not_authorized" };
  }
  if (!keeper?.id || !duplicate?.id || keeper.id === duplicate.id) {
    return { ok: false, reason: "merge_target_required" };
  }
  return {
    ok: true,
    audit: { action: "merge_guest", keeperId: keeper.id, duplicateId: duplicate.id, actorRole },
    financialWrites: 0,
  };
}
