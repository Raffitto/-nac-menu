import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createProposalStore } from "./proposalStore";
import { handleProposalRequest } from "./proposalApi";
import { applyExceptionCorrections, validateExceptionCorrection } from "./exceptionCorrections";
import { buildRecipeReviewDocument } from "./recipeReview";

const dir = mkdtempSync(join(tmpdir(), "nac-proposals-"));
const path = join(dir, "state.json");
const store = createProposalStore({ path });

afterAll(() => {
  rmSync(dir, { recursive: true, force: true });
});

const packageDoc = JSON.parse(readFileSync("staging/recipe-evidence/2026-12-02/ingredient-proposals.json", "utf8"));

test("seeds all packaged proposals and persists verify/reject with audit", () => {
  const seeded = store.seedFromPackage(packageDoc);
  expect(seeded.seeded).toBe(true);
  expect(seeded.counts.proposed).toBe(917);
  const listed = store.list({ status: "proposed", confidence: "high" });
  expect(listed.rows.length).toBeGreaterThan(0);
  const first = listed.rows[0];
  const verified = store.decide({
    proposalId: first.proposalId,
    action: "verify",
    actor: { role: "branch_manager", email: "gm@nac.test", branchIds: ["khobar"] },
  });
  expect(verified.ok).toBe(true);
  expect(verified.record.active).toBe(false);
  expect(verified.record.humanCode).toMatch(/^NAC-/);
  expect(store.list({ status: "verified" }).rows.some((row) => row.proposalId === first.proposalId)).toBe(true);
  expect(store.load().audit[0].action).toBe("verify");
});

test("bulk verify does not auto-verify ambiguous identities", () => {
  const ambiguous = store.list({ status: "ambiguous" }).rows[0];
  expect(ambiguous).toBeTruthy();
  const blocked = store.bulkDecide({
    proposalIds: [ambiguous.proposalId],
    action: "verify",
    actor: { role: "branch_manager", email: "gm@nac.test", branchIds: ["khobar"] },
    confirmAmbiguous: false,
  });
  expect(blocked.results[0].ok).toBe(false);
  expect(blocked.results[0].reason).toBe("ambiguous_sku");
});

test("concurrent verify of the same proposal conflicts under exclusive lock", async () => {
  const proposalId = store.list({ status: "proposed" }).rows[1]?.proposalId
    || store.list({ status: "proposed" }).rows[0]?.proposalId;
  expect(proposalId).toBeTruthy();
  const actor = { role: "branch_manager", email: "gm@nac.test", branchIds: ["khobar"] };
  const results = await Promise.all([
    Promise.resolve(store.decide({ proposalId, action: "verify", actor })),
    Promise.resolve(store.decide({ proposalId, action: "verify", actor })),
  ]);
  const okCount = results.filter((row) => row.ok).length;
  const conflict = results.some((row) => !row.ok && (row.reason === "proposal_conflict" || row.reason === "proposal_not_found"));
  expect(okCount).toBe(1);
  expect(conflict).toBe(true);
});

test("proposal API rejects waiters and forged roles", async () => {
  const request = new Request("http://local/ingredient-proposals", {
    method: "GET",
    headers: { authorization: "Bearer token" },
  });
  const forbidden = await handleProposalRequest(request, {
    supabaseUrl: "https://tilzbcxvaehcgygqdzkx.supabase.co",
    verifyToken: async () => ({ email: "waiter@nac.test" }),
    loadAccess: async () => ({ role: "waiter", branchIds: ["khobar"] }),
    store,
  });
  expect(forbidden.status).toBe(403);
  const forged = await handleProposalRequest(new Request("http://local/ingredient-proposals?role=ceo", {
    method: "GET",
    headers: { authorization: "Bearer token" },
  }), {
    supabaseUrl: "https://tilzbcxvaehcgygqdzkx.supabase.co",
    verifyToken: async () => ({ email: "spy@nac.test" }),
    loadAccess: async () => ({ role: "waiter", branchIds: ["khobar"] }),
    store,
  });
  expect(forged.status).toBe(403);
});

test("exception corrections require provenance and recalculate readiness", () => {
  expect(validateExceptionCorrection({ observationKey: "x" }).ok).toBe(false);
  const lines = [{
    parentIdentity: "foodics_product:p1",
    priorityTier: 0,
    observationKey: "line-1",
    childFoodicsInventoryIdentity: "foodics_inventory_item:i1",
    observedQuantity: 9,
    lineUnitStatus: "MISSING",
    recoveredLineUnit: null,
    lineUnitEvidence: [],
    lineToStorageConversionStatus: "DERIVABLE",
    lineToStorageFactor: 1,
    nacIngredientIdentityStatus: "MISSING",
    nacIngredientId: null,
    sourceLineCostEvidenceIds: [],
    historicalPriceEvidenceIds: [],
  }];
  const result = applyExceptionCorrections({
    lines,
    corrections: [{
      observationKey: "line-1",
      field: "line_unit",
      value: "Gm",
      sourceFile: "sources/oct18.csv",
      sourceObservedOn: "2026-10-18",
      sourceSha256: "abc",
      sourceRow: 3,
      verification: "VERIFIED_SOURCE",
    }],
  });
  expect(result.applied).toHaveLength(1);
  expect(result.inventedValues).toBe(0);
  const document = buildRecipeReviewDocument({
    products: [{ recordType: "foodics_product", nativeId: "p1", name: "Affogato", sku: "sk-1175" }],
    placements: [{ foodicsProductIdentity: "foodics_product:p1" }],
    lines: result.lines,
  });
  expect(document.counts.reviewable).toBe(1);
});
