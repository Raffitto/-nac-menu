import { barLayout, finiteOrNull, mixSlices, seriesMax, sparklinePoints } from "./enterpriseChartMath";

describe("enterpriseChartMath", () => {
  test("never coerces missing chart values to zero", () => {
    expect(finiteOrNull(null)).toBeNull();
    expect(finiteOrNull(undefined)).toBeNull();
    expect(finiteOrNull("")).toBeNull();
    expect(finiteOrNull(0)).toBe(0);
    expect(seriesMax([null, undefined])).toBeNull();
    expect(seriesMax([0, 4])).toBe(4);
  });

  test("sparkline skips missing points and needs two verified values", () => {
    expect(sparklinePoints([null, null])).toBe("");
    expect(sparklinePoints([10])).toBe("");
    expect(sparklinePoints([10, 20, null, 15]).split(" ").length).toBe(3);
  });

  test("bar layout marks missing days instead of drawing a zero bar", () => {
    const layout = barLayout([
      { date: "2026-12-21", value: 100 },
      { date: "2026-12-22", value: null },
      { date: "2026-12-23", value: 0 },
    ]);
    expect(layout.bars[1].missing).toBe(true);
    expect(layout.bars[1].height).toBe(0);
    expect(layout.bars[2].value).toBe(0);
    expect(layout.bars[2].height).toBeGreaterThan(0);
  });

  test("category mix ignores unavailable slices", () => {
    const slices = mixSlices([
      { label: "Food", value: 70 },
      { label: "Drink", value: 30 },
      { label: "Missing", value: null },
    ]);
    expect(slices).toHaveLength(2);
    expect(slices[0].share).toBeCloseTo(0.7);
  });
});
