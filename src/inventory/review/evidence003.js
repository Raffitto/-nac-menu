/**
 * Ingest NAC-RECIPE-EVIDENCE-003 into the review-only exception queue.
 * Only the one historically verified correction may become DERIVABLE.
 * The 161 partial current-unit observations stay unresolved historically.
 * The 17 conversion conflicts stay blocked.
 */
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { applyExceptionCorrections } from "./exceptionCorrections.js";
import { buildRecipeReviewDocument } from "./recipeReview.js";

export const EVIDENCE_003_DEFAULT_ROOT =
  "/Users/raffiazarian/Documents/NAC-OS-SHARED/recipes/integration/recipe-evidence-003-2026-12-02";

export const EVIDENCE_003_EXPECTED = Object.freeze({
  exceptionCount: 179,
  verifiedHistorical: 1,
  partiallyResolved: 161,
  conversionManagement: 17,
  verifiedObservationKey: "2026-11-07:foodics_preparation:a1dca78f-0663-4f55-8b68-7e4bc945e4e6:8",
  verifiedUnit: "Gm",
  verifiedQuantity: 11.587,
});

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function parseJsonl(path) {
  return readFileSync(path, "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

export function verifyEvidence003Package(root = EVIDENCE_003_DEFAULT_ROOT) {
  const sumsPath = join(root, "SHA256SUMS.txt");
  if (!existsSync(sumsPath)) return { ok: false, reason: "checksums_missing" };
  const failures = [];
  for (const line of readFileSync(sumsPath, "utf8").split("\n")) {
    const match = /^([a-f0-9]{64})\s+(\S+)$/i.exec(line.trim());
    if (!match) continue;
    const [, expected, file] = match;
    const full = join(root, file);
    if (!existsSync(full)) {
      failures.push({ file, reason: "missing" });
      continue;
    }
    const actual = sha256File(full);
    if (actual !== expected) failures.push({ file, reason: "mismatch", expected, actual });
  }
  if (failures.length) return { ok: false, reason: "checksum_failed", failures };
  for (const required of ["summary.json", "exception-review.jsonl", "verified-historical-corrections.jsonl"]) {
    if (!existsSync(join(root, required))) {
      return { ok: false, reason: "package_incomplete", missing: required };
    }
  }
  const summary = JSON.parse(readFileSync(join(root, "summary.json"), "utf8"));
  const review = parseJsonl(join(root, "exception-review.jsonl"));
  const verified = parseJsonl(join(root, "verified-historical-corrections.jsonl"));
  if (summary.exceptionCount !== EVIDENCE_003_EXPECTED.exceptionCount) {
    return { ok: false, reason: "count_mismatch", summary };
  }
  if (review.length !== EVIDENCE_003_EXPECTED.exceptionCount) {
    return { ok: false, reason: "review_count_mismatch", count: review.length };
  }
  if (verified.length !== EVIDENCE_003_EXPECTED.verifiedHistorical) {
    return { ok: false, reason: "verified_count_mismatch", count: verified.length };
  }
  return { ok: true, summary, review, verified };
}

/**
 * Map Work package rows into queue status for the management UI.
 * Partial units never become historically verified.
 */
export function classifyEvidence003Rows(packageResult) {
  if (!packageResult?.ok) return packageResult;
  const verifiedHistorical = [];
  const partialUnits = [];
  const conversionConflicts = [];
  for (const row of packageResult.review) {
    if (row.classification === "Resolved with verified evidence") {
      verifiedHistorical.push(row);
    } else if (row.classification === "Requires operational management confirmation") {
      conversionConflicts.push(row);
    } else {
      partialUnits.push(row);
    }
  }
  return {
    ok: true,
    awaitingWork: false,
    workTask: "NAC-RECIPE-EVIDENCE-003",
    counts: {
      total: packageResult.review.length,
      verifiedHistorical: verifiedHistorical.length,
      partialUnits: partialUnits.length,
      conversionConflicts: conversionConflicts.length,
      autoAppliedPartials: 0,
    },
    verifiedHistorical,
    partialUnits,
    conversionConflicts,
    queues: {
      verifiedHistorical,
      partialUnits,
      conversionConflicts,
    },
    inventedValues: 0,
    operationallyApproved: false,
  };
}

/**
 * Build a single applyable correction from the verified historical row only.
 * Partial current-unit observations are never mapped into corrections.
 */
export function verifiedCorrectionFromEvidence003(verifiedRows = []) {
  const corrections = [];
  for (const row of verifiedRows) {
    if (row.applyAutomatically === true) continue;
    if (row.operationallyApproved === true) continue;
    if (row.field !== "nativeLineUnit" && row.field !== "line_unit") continue;
    if (!row.observationKey || !row.proposedValue) continue;
    if (!row.evidenceSha256 || !row.evidenceFile || !row.sourceObservedAt) continue;
    corrections.push({
      observationKey: row.observationKey,
      field: "line_unit",
      value: row.proposedValue,
      sourceFile: row.evidenceFile,
      sourceObservedOn: String(row.sourceObservedAt).slice(0, 10),
      sourceSha256: row.evidenceSha256,
      sourceRow: row.evidencePage || null,
      verification: "VERIFIED_SOURCE",
      note: "Work NAC-RECIPE-EVIDENCE-003 historically verified unit; not recipe approval",
      invented: false,
    });
  }
  return corrections;
}

export function ingestEvidence003({
  root = EVIDENCE_003_DEFAULT_ROOT,
  lines = [],
  products = [],
  placements = [],
  applyVerifiedHistorical = true,
} = {}) {
  const verified = verifyEvidence003Package(root);
  if (!verified.ok) return { ...verified, document: null, history: [], applied: [], rejected: [] };
  const classified = classifyEvidence003Rows(verified);
  const corrections = applyVerifiedHistorical
    ? verifiedCorrectionFromEvidence003(verified.verified)
    : [];
  let appliedResult = {
    ok: true,
    lines,
    applied: [],
    rejected: [],
    history: [],
    inventedValues: 0,
  };
  if (corrections.length) {
    appliedResult = applyExceptionCorrections({ lines, corrections });
  }
  // Partial units and conversions are never auto-applied into historical DERIVABLE state.
  return {
    ok: true,
    awaitingWork: false,
    workTask: "NAC-RECIPE-EVIDENCE-003",
    package: {
      summary: verified.summary,
      counts: classified.counts,
    },
    queues: classified.queues,
    correctionsAvailable: corrections,
    applied: appliedResult.applied,
    rejected: appliedResult.rejected,
    history: appliedResult.history,
    lines: appliedResult.lines,
    document: buildRecipeReviewDocument({
      products,
      placements,
      lines: appliedResult.lines,
    }),
    inventedValues: 0,
    autoAppliedPartials: 0,
    conversionConflictsCleared: 0,
    operationallyApproved: false,
  };
}

export function exceptionStatusForManagers(ingestResult) {
  const counts = ingestResult?.package?.counts || ingestResult?.counts || {};
  return {
    workTask: "NAC-RECIPE-EVIDENCE-003",
    verifiedHistorical: counts.verifiedHistorical || 0,
    partialUnits: counts.partialUnits || 0,
    conversionConflicts: counts.conversionConflicts || 0,
    note: "161 partial current-unit observations are not historically verified. 17 conversions stay blocked.",
    operationallyApproved: false,
  };
}
