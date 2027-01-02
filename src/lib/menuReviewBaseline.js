import { supabase } from "./supabase";

/** Metadata-only baseline reset. It does not apply/restore menu records or
 * consume private drafts. The database verifies the current canonical snapshot. */
export async function resetMenuReviewBaseline(branch, idempotencyKey, client = supabase) {
  if (!branch || !idempotencyKey || !client?.rpc) throw new Error("Menu review baseline unavailable.");
  const call = async (name, args) => {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    if (!data) throw new Error("Review baseline receipt unavailable.");
    return data;
  };
  const publication = await call("publish_menu_branch", {
    p_branch: branch,
    p_change_summary: { action: "baseline_reset", entity_type: "menu_branch", entity_id: branch, changed_fields: { reason: "accept_current_live_as_baseline" } },
    p_idempotency_key: idempotencyKey,
  });
  if (!publication.id || publication.branch_id !== branch || !publication.snapshot_fingerprint)
    throw new Error("Review baseline receipt had an unexpected scope.");
  // An already verified identical baseline needs no write. Avoid marking an
  // existing live publication failed if a concurrent editor changes the menu.
  const verified = publication.status === "live" && publication.verification_result?.verified === true
    ? publication : await call("verify_menu_publication", { p_publication_id: publication.id });
  if (verified.id !== publication.id || verified.branch_id !== branch || verified.status !== "live"
    || verified.verification_result?.verified !== true || verified.snapshot_fingerprint !== publication.snapshot_fingerprint)
    throw new Error("The current menu changed or the review baseline could not be verified. No history was cleared locally.");
  const status = await call("get_menu_publish_status", { p_branch: branch });
  if (status.branch_id !== branch || status.sync_status !== "healthy"
    || status.current_fingerprint !== verified.snapshot_fingerprint || status.guest_fingerprint !== verified.snapshot_fingerprint)
    throw new Error("The current menu changed after verification. Refresh review before starting fresh again.");
  return { verified, status };
}
