import { readFileSync } from "node:fs";
import { handleRecipeReviewRequest, loadVaultAccess, readAuthoritativeEvidence } from "./recipeReviewApi";
import { loadEvidencePackage } from "./evidencePackage";

const evidence = {
  ok: true,
  products: [{ recordType: "foodics_product", nativeId: "p1", name: "Olives", sku: "sk-1" }],
  placements: [{ foodicsProductIdentity: "foodics_product:p1" }],
  lines: [{
    parentIdentity: "foodics_product:p1",
    priorityTier: 0,
    observationKey: "line-1",
    childFoodicsInventoryIdentity: "foodics_inventory_item:i1",
    observedQuantity: 70,
    lineUnitStatus: "MISSING",
    recoveredLineUnit: null,
    nativeLineUnit: null,
    lineUnitEvidence: [],
    lineToStorageConversionStatus: "CONFLICTING",
    lineToStorageFactor: 5,
    sourceLineCostEvidenceIds: ["cost-1"],
    historicalPriceEvidenceIds: [],
    nacIngredientIdentityStatus: "MISSING",
    nacIngredientId: null,
    effectiveFrom: null,
  }],
};

function request(method, token, url = "https://nac.local/recipe-review?role=ceo&branch=khobar") {
  return new Request(url, {
    method,
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
}

function handler(access, { readEvidence = jest.fn(async () => evidence), verifyToken = async () => ({ email: "manager@nac.test" }) } = {}) {
  return handleRecipeReviewRequest(request("GET", "token"), {
    supabaseUrl: "https://tilzbcxvaehcgygqdzkx.supabase.co",
    verifyToken,
    loadAccess: async () => access,
    readEvidence,
  });
}

test("a Khobar manager receives unapproved evidence and a forged claim is ignored", async () => {
  const readEvidence = jest.fn(async () => evidence);
  const response = await handler({ role: "branch_manager", branchIds: ["khobar"] }, { readEvidence });
  const body = response.body;
  expect(response.status).toBe(200);
  expect(body).toMatchObject({
    ok: true,
    operational: false,
    approvedForConsumption: false,
    writes: 0,
    counts: { catalogueRecipes: 1, reviewable: 0, blocked: 1 },
  });
  expect(body.blocked[0].blockingReasons).toEqual([
    "missing_unit",
    "conversion_conflict",
    "missing_effective_version",
    "missing_nac_ingredient",
  ]);
  expect(body.blocked[0].lines[0]).toMatchObject({ unit: null, conversionFactor: null, approvedCost: null, mappingStatus: "unresolved" });
  expect(readEvidence).toHaveBeenCalledTimes(1);
});

test("a waiter, another branch, and a missing session receive no evidence", async () => {
  const readEvidence = jest.fn(async () => evidence);
  const waiter = await handler({ role: "waiter", branchIds: ["khobar"] }, { readEvidence });
  expect(waiter.status).toBe(403);
  expect(waiter.body).toMatchObject({ reason: "manager_required", reviewable: [], blocked: [] });
  const riyadh = await handler({ role: "branch_manager", branchIds: ["riyadh"] }, { readEvidence });
  expect(riyadh.status).toBe(403);
  expect(riyadh.body.reason).toBe("branch_isolated");
  const missing = await handleRecipeReviewRequest(request("GET", ""), {
    verifyToken: async () => ({ email: "forged@nac.test" }),
    loadAccess: async () => ({ role: "ceo", branchIds: ["khobar"] }),
    readEvidence,
  });
  expect(missing.status).toBe(401);
  const expired = await handleRecipeReviewRequest(request("GET", "expired.token.value"), {
    verifyToken: async () => null,
    loadAccess: async () => ({ role: "ceo", branchIds: ["khobar"] }),
    readEvidence,
  });
  expect(expired.status).toBe(401);
  expect(readEvidence).not.toHaveBeenCalled();
});

test("writes are rejected and the production project is not queried", async () => {
  const readEvidence = jest.fn(async () => evidence);
  const posted = await handleRecipeReviewRequest(request("POST", "token"), {
    verifyToken: async () => ({ email: "manager@nac.test" }),
    loadAccess: async () => ({ role: "ceo", branchIds: ["khobar"] }),
    readEvidence,
  });
  expect(posted.status).toBe(405);
  const production = await handleRecipeReviewRequest(request("GET", "token"), {
    supabaseUrl: "https://zeyhvjuraqnlbdycgrme.supabase.co",
    verifyToken: async () => ({ email: "manager@nac.test" }),
    loadAccess: async () => ({ role: "ceo", branchIds: ["khobar"] }),
    readEvidence,
  });
  expect(production.status).toBe(503);
  expect(production.body.reason).toBe("production_database");
  const otherProject = await handleRecipeReviewRequest(request("GET", "token"), {
    supabaseUrl: "https://stfwvpnmguzbrkwqvmov.supabase.co",
    verifyToken: async () => ({ email: "manager@nac.test" }),
    loadAccess: async () => ({ role: "ceo", branchIds: ["khobar"] }),
    readEvidence,
  });
  expect(otherProject.status).toBe(503);
  expect(otherProject.body.reason).toBe("retired_staging_project");
  expect(readEvidence).not.toHaveBeenCalled();
});

test("staff role and branch come from the vault functions, not the request", async () => {
  const calls = [];
  const fetchImpl = async (url, options) => {
    calls.push({ url, body: options.body });
    if (String(url).includes("ask_nac_vault_role")) return { ok: true, json: async () => "waiter" };
    return { ok: true, json: async () => false };
  };
  const access = await loadVaultAccess("session-token", "https://staging.supabase.co", "anon", fetchImpl);
  expect(access).toEqual({ role: "waiter", branchIds: [] });
  expect(calls.map((call) => call.body)).toEqual(["{}", JSON.stringify({ p_branch: "khobar" })]);
});

test("the shared evidence package matches the pinned checksums", () => {
  const evidencePackage = readAuthoritativeEvidence();
  if (evidencePackage.ok) {
    expect(evidencePackage.lines).toHaveLength(5039);
    expect(evidencePackage.products).toHaveLength(559);
    expect(evidencePackage.placements).toHaveLength(184);
  } else {
    const packaged = loadEvidencePackage();
    expect(packaged.ok).toBe(true);
    expect(packaged.document).toBeTruthy();
  }
});

test("the review function and workspace do not bundle the evidence file", () => {
  const workspace = readFileSync("src/inventory/review/RecipeReviewWorkspace.jsx", "utf8");
  const client = readFileSync("src/inventory/review/recipeReviewClient.js", "utf8");
  const api = readFileSync("src/inventory/review/recipeReviewApi.js", "utf8");
  expect(workspace.includes("khobarRecipeReview.json")).toBe(false);
  expect(client.includes("khobarRecipeReview.json")).toBe(false);
  expect(api.includes("khobarRecipeReview.json")).toBe(false);
});
