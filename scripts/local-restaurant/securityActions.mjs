import { createHash, randomBytes } from "node:crypto";
import {
  REVOKE_DEV_SESSION_SQL,
  ROTATE_GUEST_JOIN_SQL,
  rotateJoinAuthorized,
} from "../../src/restaurant/security/accessControls.js";

export async function rotateGuestJoin(client, session, body) {
  if (!rotateJoinAuthorized(session?.role)) return { ok: false, reason: "manager_required", rotated: 0 };
  const checkoutId = String(body?.checkoutId || "").trim();
  if (!checkoutId) return { ok: false, reason: "checkout_required", rotated: 0 };
  const joinCode = randomBytes(18).toString("base64url");
  const nextHash = createHash("sha256").update(joinCode).digest("hex");
  const updated = await client.query(ROTATE_GUEST_JOIN_SQL, [checkoutId, session.branchId, nextHash]);
  if (!updated.rowCount) return { ok: false, reason: "checkout_not_found", rotated: 0 };
  return {
    ok: true,
    rotated: updated.rowCount,
    checkoutId: updated.rows[0].id,
    joinCode,
    expiresAt: updated.rows[0].join_code_expires_at,
    expiresInHours: 24,
  };
}

export async function revokeCurrentDevSession(queryable, tokenHash) {
  if (!tokenHash) return { ok: false, reason: "dev_session_required", revoked: false };
  const updated = await queryable.query(REVOKE_DEV_SESSION_SQL, [tokenHash]);
  if (updated.rows[0]?.revoked !== true) return { ok: false, reason: "session_not_active", revoked: false };
  return { ok: true, revoked: true };
}

export async function handleSecurityAction(client, session, body) {
  if (body?.action === "rotateGuestJoin") return rotateGuestJoin(client, session, body);
  if (body?.action === "revokeSession") return revokeCurrentDevSession(client, session?.tokenHash);
  return null;
}
