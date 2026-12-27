/**
 * Pure helpers for enterprise SVG charts. Missing values stay null — never coerced to 0.
 */

export function finiteOrNull(value) {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function seriesMax(values) {
  const nums = (values || []).map(finiteOrNull).filter((n) => n !== null);
  if (!nums.length) return null;
  return Math.max(...nums, 0);
}

export function sparklinePoints(values, { width = 120, height = 32, pad = 2 } = {}) {
  const nums = (values || []).map(finiteOrNull);
  const present = nums.filter((n) => n !== null);
  if (present.length < 2) return "";
  const max = Math.max(...present);
  const min = Math.min(...present);
  const span = max - min || 1;
  const innerW = width - pad * 2;
  const innerH = height - pad * 2;
  return nums
    .map((n, i) => {
      if (n === null) return null;
      const x = pad + (i / Math.max(nums.length - 1, 1)) * innerW;
      const y = pad + innerH - ((n - min) / span) * innerH;
      return x.toFixed(1) + "," + y.toFixed(1);
    })
    .filter(Boolean)
    .join(" ");
}

export function barLayout(series, { width = 420, height = 160, padBottom = 24, padX = 8 } = {}) {
  const rows = Array.isArray(series) ? series : [];
  const max = seriesMax(rows.map((row) => row?.value));
  if (!rows.length || max === null) {
    return { bars: [], max: null, width, height };
  }
  const usable = height - padBottom - 8;
  const slot = (width - padX * 2) / rows.length;
  const barWidth = Math.max(6, slot - 4);
  const bars = rows.map((row, idx) => {
    const value = finiteOrNull(row?.value);
    const barH = value === null ? 0 : Math.max(value === 0 ? 2 : 4, Math.round((value / Math.max(max, 1)) * usable));
    return {
      key: row.key || row.date || String(idx),
      label: row.label || row.date || "",
      value,
      x: padX + idx * slot,
      y: height - padBottom - barH,
      width: barWidth,
      height: barH,
      missing: value === null,
    };
  });
  return { bars, max, width, height };
}

export function mixSlices(parts) {
  const rows = (parts || [])
    .map((part) => ({ ...part, value: finiteOrNull(part?.value) }))
    .filter((part) => part.value !== null && part.value > 0);
  const total = rows.reduce((sum, part) => sum + part.value, 0);
  if (!total) return [];
  return rows.map((part) => ({
    ...part,
    share: part.value / total,
  }));
}
