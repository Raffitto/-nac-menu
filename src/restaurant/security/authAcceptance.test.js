import { signManagementJwt, verifyManagementJwt, MANAGEMENT_AUDIENCE } from "./identityBridge";
import { managementLoginDecision } from "./servicePin";
import { selectStaffGrant } from "../../../scripts/local-restaurant/staffGrant.mjs";

const secret = "synthetic-supabase-secret";
const issuer = "https://synthetic.supabase.co/auth/v1";

function token(aal) {
  return signManagementJwt({
    email: "manager.khobar@nac.test",
    secret,
    kid: "supabase",
    issuer,
    audience: MANAGEMENT_AUDIENCE,
    aal,
  });
}

test("a Supabase-compatible management token verifies without a client role", () => {
  const verified = verifyManagementJwt(token("aal2"), {
    keys: [{ kid: "supabase", secret, issuer }],
    issuer,
    audience: MANAGEMENT_AUDIENCE,
  });
  expect(verified.ok).toBe(true);
  expect(verified.email).toBe("manager.khobar@nac.test");
  expect(verified.mfaVerified).toBe(true);
  expect(verified.role).toBeUndefined();
  expect(verified.branchId).toBeUndefined();
});

test("missing MFA and a forged Supabase token fail closed", () => {
  const unverified = verifyManagementJwt(token("aal1"), {
    keys: [{ kid: "supabase", secret, issuer }],
    issuer,
    audience: MANAGEMENT_AUDIENCE,
  });
  expect(unverified.ok).toBe(true);
  expect(unverified.mfaVerified).toBe(false);
  expect(managementLoginDecision({ passwordAccepted: true, mfaCode: "", mfaSecret: "" }).reason).toBe("mfa_not_enrolled");
  const forged = verifyManagementJwt(token("aal2"), {
    keys: [{ kid: "supabase", secret: "other-secret", issuer }],
    issuer,
    audience: MANAGEMENT_AUDIENCE,
  });
  expect(forged.ok).toBe(false);
});

test("a grant does not follow a client branch or anonymous identity", () => {
  const grants = [{ role: "manager", branch_id: "khobar" }];
  expect(selectStaffGrant(grants, "riyadh").reason).toBe("branch_forbidden");
  expect(selectStaffGrant([], "khobar").reason).toBe("branch_forbidden");
  expect(selectStaffGrant(grants, "khobar")).toMatchObject({ ok: true, role: "manager", branchId: "khobar" });
});
