/**
 * Local restaurant access controls.
 * Password limiting applies only to password login.
 * Polled routes stay unlimited.
 * A null guest join expiry stays valid until a manager rotates that one checkout.
 */

export const PASSWORD_LOGIN_LIMIT = 8;
export const PASSWORD_LOGIN_WINDOW_MS = 60 * 1000;

export const POLLED_PATHS = ["/state", "/connected/inbox", "/health"];

export function isPolledPath(pathname) {
  return POLLED_PATHS.includes(String(pathname || ""));
}

export function passwordLoginLimited(attempts, email, now = Date.now(), limit = PASSWORD_LOGIN_LIMIT) {
  const key = String(email || "").trim().toLowerCase();
  const recent = (attempts.get(key) || []).filter((at) => now - at < PASSWORD_LOGIN_WINDOW_MS);
  recent.push(now);
  attempts.set(key, recent);
  return recent.length > limit;
}

export function publicHealthBody({ databaseUp, authMode, demo }) {
  return {
    ok: databaseUp === true,
    database: authMode === "supabase" ? "supabase" : "local",
    production: false,
    db: databaseUp ? "up" : "down",
    demo: demo === true,
    realtime: authMode === "supabase" ? "poll" : "events",
  };
}

export function ownerAuthorized(email, owners) {
  if (!owners || typeof owners.has !== "function") return false;
  return owners.has(String(email || "").trim().toLowerCase());
}

export function devSessionVisible(row, grant, now = new Date()) {
  if (!row || !grant) return false;
  if (row.revoked_at || grant.revoked_at) return false;
  const expires = new Date(row.expires_at).getTime();
  if (!Number.isFinite(expires) || expires <= now.getTime()) return false;
  if (String(row.email || "").toLowerCase() !== String(grant.email || "").toLowerCase()) return false;
  if (row.role !== grant.role || row.branch_id !== grant.branch_id) return false;
  return true;
}

export function revokeSessionRow(row, revokedAt) {
  if (!row || row.revoked_at) return { ...(row || {}), revoked: false };
  return { ...row, revoked_at: revokedAt, revoked: true };
}

export const DEV_SESSION_LOOKUP_SQL = `select s.email, s.role, s.branch_id, s.token_hash
     from restaurant_dev_sessions s
     join restaurant_staff_grants g
       on lower(g.email) = lower(s.email) and g.role = s.role and g.branch_id = s.branch_id and g.revoked_at is null
     where s.token_hash = $1 and s.revoked_at is null and s.expires_at > now()`;

export const REVOKE_DEV_SESSION_SQL = `update restaurant_dev_sessions
     set revoked_at = now()
     where token_hash = $1 and revoked_at is null
     returning token_hash`;

export const ROTATE_GUEST_JOIN_SQL = `update restaurant_guest_checkouts
     set join_code_hash = $3,
         join_code_expires_at = now() + interval '24 hours'
     where id = $1 and branch_id = $2
     returning id, join_code_expires_at`;

export function rotateJoinAuthorized(role) {
  return role === "manager" || role === "administrator";
}

export function applyJoinRotation(checkouts, { id, branchId, nextHash, now }) {
  let rotated = 0;
  const next = checkouts.map((row) => {
    if (row.id !== id || row.branch_id !== branchId) return row;
    rotated += 1;
    return {
      ...row,
      join_code_hash: nextHash,
      join_code_expires_at: new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString(),
    };
  });
  return { checkouts: next, rotated };
}
