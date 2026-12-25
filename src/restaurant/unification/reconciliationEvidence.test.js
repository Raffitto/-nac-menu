import {
  RECONCILIATION_EVIDENCE_META,
  RECONCILIATION_TABS,
  QUANTITY_DRIFTS,
  SEA_BASS_EXCEPTION,
  JANUARY_CARD_CANDIDATES,
  CHEESECAKE_RECOVERY,
  PRESERVED_BLOCKERS,
} from "./reconciliationEvidence";

function assertDormantGovernance(record) {
  expect(record.approved).toBe(false);
  expect(record.operationallyApproved).toBe(false);
  expect(record.canonicalId).toBeNull();
  expect(Object.isFrozen(record)).toBe(true);
}

test("root metadata preserves strict read-only governance flags and verified counts", () => {
  assertDormantGovernance(RECONCILIATION_EVIDENCE_META);
  expect(RECONCILIATION_EVIDENCE_META.auditDate).toBe("2026-12-26");
  expect(RECONCILIATION_EVIDENCE_META.liveWritesAllowed).toBe(false);
  expect(RECONCILIATION_EVIDENCE_META.releaseState).toBe("REVIEW_ONLY_BLOCKED");
  expect(RECONCILIATION_EVIDENCE_META.summaryCounts).toEqual({
    quantityDrifts: 6,
    workbookOnlyExceptions: 1,
    unmatchedJanuaryCards: 7,
    highConfidenceIdentityCandidates: 5,
    strongIncompleteIdentityCandidates: 1,
    noLiveProductMatch: 1,
    cheesecakeLiveBomLines: 0,
    unresolvedIdentityLines: 30,
    liveFoodicsOnlyBomLines: 1138,
    crossTypeSkuCollisions: 465,
    inventoryItemsAudited: 1699,
    productsAudited: 719,
  });
});

test("6 three-way quantity drifts carry exact classifications, typed UUIDs, and dormant flags", () => {
  expect(QUANTITY_DRIFTS).toHaveLength(6);
  for (const row of QUANTITY_DRIFTS) {
    assertDormantGovernance(row);
    expect(row.productUuid).toMatch(/^foodics_product:/);
    expect(row.inventoryUuid).toMatch(/^foodics_inventory_item:/);
  }
  expect(QUANTITY_DRIFTS.map((r) => r.classification)).toEqual([
    "BRAND_SUPPORTS_WORKBOOK",
    "THREE_WAY_CONFLICT",
    "PREPARATION_VARIANT_CONFLICT",
    "THREE_WAY_CONFLICT",
    "THREE_WAY_CONFLICT",
    "NO_QUANTITATIVE_BRAND_EVIDENCE",
  ]);
});

test("Sea Bass Creole watercress exception is confirmed missing from live BOM and remains dormant", () => {
  assertDormantGovernance(SEA_BASS_EXCEPTION);
  expect(SEA_BASS_EXCEPTION.productSku).toBe("sk-2456");
  expect(SEA_BASS_EXCEPTION.missingIngredientSku).toBe("sk-0880");
  expect(SEA_BASS_EXCEPTION.confirmedBrandQty).toBe("10 g");
  expect(SEA_BASS_EXCEPTION.classification).toBe("SOURCE_CONFIRMED_MISSING_LIVE_BOM");
  expect(SEA_BASS_EXCEPTION.currentLiveBomLines).toHaveLength(6);
});

test("7 unmatched January cards match exact confidence buckets and never assert Khobar branch availability", () => {
  expect(JANUARY_CARD_CANDIDATES).toHaveLength(7);
  for (const card of JANUARY_CARD_CANDIDATES) {
    assertDormantGovernance(card);
    expect(card.branchAvailabilityVerified).toBe(false);
  }
  const high = JANUARY_CARD_CANDIDATES.filter((c) => c.classification === "IDENTITY_CANDIDATE_HIGH_CONFIDENCE");
  const strongIncomplete = JANUARY_CARD_CANDIDATES.filter((c) => c.classification === "IDENTITY_CANDIDATE_STRONG_BUT_INCOMPLETE");
  const noMatch = JANUARY_CARD_CANDIDATES.filter((c) => c.classification === "NO_LIVE_PRODUCT_MATCH");
  expect(high).toHaveLength(5);
  expect(strongIncomplete).toHaveLength(1);
  expect(noMatch).toHaveLength(1);
  expect(noMatch[0].cardName).toBe("Baked Butternut Squash");
  expect(noMatch[0].candidateProductId).toBeNull();
});

test("Burnt Vanilla Cheesecake records 0 live BOM lines, byte-identical hashes, and release blockers", () => {
  assertDormantGovernance(CHEESECAKE_RECOVERY);
  expect(CHEESECAKE_RECOVERY.productSku).toBe("sk-2350");
  expect(CHEESECAKE_RECOVERY.liveBomLines).toBe(0);
  expect(CHEESECAKE_RECOVERY.cakeBatchIngredients).toHaveLength(8);
  expect(CHEESECAKE_RECOVERY.caramelSubrecipe.ingredients).toHaveLength(5);
  expect(CHEESECAKE_RECOVERY.duplicateAttachmentHashes).toHaveLength(2);
  expect(CHEESECAKE_RECOVERY.duplicateAttachmentHashes.every((h) => h.byteIdentical === true)).toBe(true);
});

test("preserved blockers retain 30 identity conflicts, 1,138 Foodics-only BOM lines, and 5 UI tabs", () => {
  expect(PRESERVED_BLOCKERS).toHaveLength(5);
  for (const b of PRESERVED_BLOCKERS) {
    assertDormantGovernance(b);
  }
  expect(PRESERVED_BLOCKERS.map((b) => b.count)).toContain("30");
  expect(PRESERVED_BLOCKERS.map((b) => b.count)).toContain("1,138");
  expect(RECONCILIATION_TABS).toHaveLength(5);
});
