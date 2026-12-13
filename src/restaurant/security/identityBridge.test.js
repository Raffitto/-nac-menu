import { signManagementJwt, verifyManagementJwt, LOCAL_MANAGEMENT_ISSUER, MANAGEMENT_AUDIENCE } from "./identityBridge";
import { restaurantCapabilityAllowed } from "./restaurantCapabilities";

const keys = [
  { kid: "local-1", secret: "current-test-secret" },
  { kid: "local-0", secret: "previous-test-secret" },
];
const now = Date.parse("2026-11-25T12:00:00Z");

function token(overrides = {}) {
  return signManagementJwt({
    email: "manager.khobar@nac.test",
    secret: "current-test-secret",
    issuer: LOCAL_MANAGEMENT_ISSUER,
    audience: MANAGEMENT_AUDIENCE,
    now,
    aal: "aal2",
    ...overrides,
  });
}

test("a management token verifies without accepting a role claim", () => {
  const verified = verifyManagementJwt(token(), { keys, issuer: LOCAL_MANAGEMENT_ISSUER, audience: MANAGEMENT_AUDIENCE, now });
  expect(verified).toMatchObject({ ok: true, email: "manager.khobar@nac.test", mfaVerified: true });
  expect(verified.role).toBeUndefined();
  expect(verified.branchId).toBeUndefined();
});

test("forged, expired, wrong-audience and retired keys are rejected", () => {
  expect(verifyManagementJwt(token({ secret: "forged" }), { keys, issuer: LOCAL_MANAGEMENT_ISSUER, now }).reason).toBe("signature_rejected");
  expect(verifyManagementJwt(token({ ttlSeconds: -10 }), { keys, issuer: LOCAL_MANAGEMENT_ISSUER, now }).reason).toBe("expired");
  expect(verifyManagementJwt(token({ audience: "service" }), { keys, issuer: LOCAL_MANAGEMENT_ISSUER, now }).reason).toBe("audience_rejected");
  expect(verifyManagementJwt(token({ issuer: "https://evil.example/auth" }), { keys, issuer: LOCAL_MANAGEMENT_ISSUER, now }).reason).toBe("issuer_rejected");
  expect(verifyManagementJwt(token({ kid: "retired", secret: "previous-test-secret" }), { keys: [keys[0]], issuer: LOCAL_MANAGEMENT_ISSUER, now }).reason).toBe("unknown_key");
  expect(verifyManagementJwt(token({ kid: "local-0", secret: "previous-test-secret" }), { keys, issuer: LOCAL_MANAGEMENT_ISSUER, now }).ok).toBe(true);
  expect(verifyManagementJwt(token({ kid: "" }), { keys, issuer: LOCAL_MANAGEMENT_ISSUER, now }).reason).toBe("key_id_required");
});

test("restaurant capabilities stay on the grant role", () => {
  expect(restaurantCapabilityAllowed("cashier", "cashier")).toBe(true);
  expect(restaurantCapabilityAllowed("cashier", "manager")).toBe(false);
  expect(restaurantCapabilityAllowed("waiter", "cashier")).toBe(false);
  expect(restaurantCapabilityAllowed("manager", "kitchen")).toBe(true);
  expect(restaurantCapabilityAllowed("cleaner", "cashier")).toBe(false);
  expect(restaurantCapabilityAllowed("administrator", "manager")).toBe(true);
});
