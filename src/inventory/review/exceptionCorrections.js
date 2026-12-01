/**
 * Accept verified Work corrections for missing units and conversion conflicts.
 * Does not invent values. Corrections must cite provenance.
 */

export function validateExceptionCorrection(correction = {}) {
  const required = ["observationKey", "field", "value", "sourceFile", "sourceObservedOn", "sourceSha256", "verification"];
  for (const key of required) {
    if (correction[key] == null || correction[key] === "") {
      return { ok: false, reason: `missing_${key}` };
    }
  }
  if (!["line_unit", "line_to_storage_factor"].includes(correction.field)) {
    return { ok: false, reason: "unsupported_field" };
  }
  if (correction.verification !== "VERIFIED_SOURCE") {
    return { ok: false, reason: "verification_required" };
  }
  if (correction.invented === true) return { ok: false, reason: "invented_values_forbidden" };
  return { ok: true };
}

export function applyExceptionCorrections({ lines = [], corrections = [], history = [] } = {}) {
  const byKey = new Map(lines.map((line) => [line.observationKey, { ...line }]));
  const applied = [];
  const rejected = [];
  const nextHistory = [...history];
  for (const correction of corrections) {
    const valid = validateExceptionCorrection(correction);
    if (!valid.ok) {
      rejected.push({ observationKey: correction.observationKey || null, reason: valid.reason });
      continue;
    }
    const line = byKey.get(correction.observationKey);
    if (!line) {
      rejected.push({ observationKey: correction.observationKey, reason: "unknown_observation" });
      continue;
    }
    if (correction.field === "line_unit") {
      if (line.lineUnitStatus !== "MISSING" && line.recoveredLineUnit != null) {
        rejected.push({ observationKey: correction.observationKey, reason: "unit_already_present" });
        continue;
      }
      line.recoveredLineUnit = correction.value;
      line.lineUnitStatus = "DERIVABLE";
      line.lineUnitEvidence = [{
        sourceFile: correction.sourceFile,
        sourceObservedOn: correction.sourceObservedOn,
        sourceSha256: correction.sourceSha256,
        sourceRow: correction.sourceRow || null,
        sourceUnit: correction.value,
        matchRule: "work_verified_correction",
      }];
    }
    if (correction.field === "line_to_storage_factor") {
      if (line.lineToStorageConversionStatus !== "CONFLICTING" && line.lineToStorageConversionStatus !== "MISSING") {
        rejected.push({ observationKey: correction.observationKey, reason: "conversion_not_blocked" });
        continue;
      }
      const factor = Number(correction.value);
      if (!(factor > 0)) {
        rejected.push({ observationKey: correction.observationKey, reason: "invalid_factor" });
        continue;
      }
      line.lineToStorageFactor = factor;
      line.lineToStorageConversionStatus = "DERIVABLE";
      line.lineToStorageNote = correction.note || "Work-verified conversion";
    }
    byKey.set(correction.observationKey, line);
    const entry = {
      at: new Date().toISOString(),
      observationKey: correction.observationKey,
      field: correction.field,
      value: correction.value,
      sourceFile: correction.sourceFile,
      sourceObservedOn: correction.sourceObservedOn,
      sourceSha256: correction.sourceSha256,
      verification: correction.verification,
    };
    applied.push(entry);
    nextHistory.unshift(entry);
  }
  return {
    ok: true,
    lines: [...byKey.values()],
    applied,
    rejected,
    history: nextHistory,
    inventedValues: 0,
  };
}

export function readinessAfterCorrections({ documentBuilder, products, placements, lines }) {
  return documentBuilder({ products, placements, lines });
}
