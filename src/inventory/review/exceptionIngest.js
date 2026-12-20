/**
 * Prepare Work-verified exception corrections for readiness recalculation.
 * Does not invent values. Waits for NAC-RECIPE-EVIDENCE-003 delivery.
 */
import { existsSync, readFileSync } from "node:fs";
import { applyExceptionCorrections } from "./exceptionCorrections.js";
import { buildRecipeReviewDocument } from "./recipeReview.js";

export const EXCEPTION_TARGETS = Object.freeze({
  missingUnits: 162,
  conversionConflicts: 17,
  workTask: "NAC-RECIPE-EVIDENCE-003",
});

export function loadWorkExceptionPackage(path) {
  if (!path || !existsSync(path)) {
    return { ok: false, reason: "package_missing", corrections: [], awaitingWork: true };
  }
  const document = JSON.parse(readFileSync(path, "utf8"));
  const corrections = Array.isArray(document.corrections) ? document.corrections : [];
  return {
    ok: true,
    awaitingWork: corrections.length === 0,
    workTask: document.workTask || EXCEPTION_TARGETS.workTask,
    corrections,
    inventedValues: document.inventedValues === true ? 1 : 0,
  };
}

export function ingestExceptionCorrections({
  lines = [],
  products = [],
  placements = [],
  packagePath = null,
  corrections = null,
} = {}) {
  const packaged = corrections
    ? { ok: true, corrections, awaitingWork: false, inventedValues: 0 }
    : loadWorkExceptionPackage(packagePath);
  if (!packaged.ok) return { ...packaged, document: null, history: [] };
  if (packaged.inventedValues) {
    return { ok: false, reason: "invented_values_forbidden", document: null, history: [] };
  }
  if (packaged.awaitingWork || packaged.corrections.length === 0) {
    return {
      ok: true,
      awaitingWork: true,
      workTask: packaged.workTask || EXCEPTION_TARGETS.workTask,
      applied: [],
      rejected: [],
      history: [],
      document: buildRecipeReviewDocument({ products, placements, lines }),
      targets: EXCEPTION_TARGETS,
    };
  }
  const applied = applyExceptionCorrections({ lines, corrections: packaged.corrections });
  return {
    ok: true,
    awaitingWork: false,
    workTask: packaged.workTask || EXCEPTION_TARGETS.workTask,
    ...applied,
    document: buildRecipeReviewDocument({ products, placements, lines: applied.lines }),
    targets: EXCEPTION_TARGETS,
  };
}
