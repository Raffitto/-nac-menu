import { MONTH_HOURS } from "../dashboard/utils/rangeState";
import {
  applySessionQualityToAggregates,
  applyLiveSessionQualityFields,
} from "./biPayloadPatches";

jest.mock("./menuEventsBiFallback", () => ({
  fetchBiSessionQualityFromMenuEvents: jest.fn(),
}));

const { fetchBiSessionQualityFromMenuEvents } = require("./menuEventsBiFallback");

const rollupAggregates = {
  total_sessions: 200,
  funnel: { qr_scans: 200, category_opens: 150, item_opens: 80 },
  session_quality: {},
  bounce_sessions: 0,
  deep_sessions: 0,
  avg_time_spent: 0,
};

const livePatch = {
  total_sessions: 10,
  funnel: { qr_scans: 10, category_opens: 8, item_opens: 5 },
  session_quality: { bounce: 2, casual: 3, engaged: 4, deep: 1, power: 0 },
  bounce_sessions: 2,
  deep_sessions: 1,
  avg_time_spent: 90,
  avg_items_per_session: 1.2,
};

describe("biPayloadPatches month rollup preservation", () => {
  beforeEach(() => {
    fetchBiSessionQualityFromMenuEvents.mockReset();
    fetchBiSessionQualityFromMenuEvents.mockResolvedValue(livePatch);
  });

  test("applySessionQualityToAggregates keeps month rollup sessions when live patch is smaller", async () => {
    const supabase = {};
    const result = await applySessionQualityToAggregates(
      supabase,
      { p_branch: null, p_hours: MONTH_HOURS },
      { ...rollupAggregates },
    );

    expect(result.total_sessions).toBe(200);
    expect(result.funnel.qr_scans).toBe(200);
    expect(result.session_quality.bounce).toBe(2);
    expect(result._sessionMetricsFromLivePatch).toBe(true);
  });

  test("today still allows live patch session totals when rollup is empty", async () => {
    const supabase = {};
    const result = await applySessionQualityToAggregates(
      supabase,
      { p_branch: null, p_hours: 24 },
      { total_sessions: 0, funnel: {} },
    );

    expect(result.total_sessions).toBe(10);
    expect(result.funnel.qr_scans).toBe(10);
  });

  test("omitted quality fields do not live-patch or clamp a distinct funnel", async () => {
    const supabase = {};
    const payload = {
      total_sessions: 4,
      by_event_type: { qr_session_start: 9 },
      funnel: {
        distinct_session_hashes: true,
        qr_scans: 1,
        category_opens: 3,
        item_opens: 2,
      },
    };
    const result = await applySessionQualityToAggregates(
      supabase,
      { p_branch: "khobar", p_hours: 24 },
      payload,
    );
    expect(fetchBiSessionQualityFromMenuEvents).not.toHaveBeenCalled();
    expect(result.funnel.category_opens).toBe(3);
    expect(result.funnel.item_opens).toBe(2);
    expect(result.funnel.distinct_session_hashes).toBe(true);
    expect(result.returning_sessions).toBeUndefined();
  });

  test("today with healthy session quality does not force live menu_events scan", async () => {
    const supabase = {};
    const healthy = {
      total_sessions: 12,
      funnel: { qr_scans: 12 },
      session_quality: { bounce: 2, casual: 3, engaged: 4, deep: 2, power: 1 },
      avg_time_spent: 90,
      bounce_sessions: 2,
      deep_sessions: 2,
    };
    const result = await applySessionQualityToAggregates(
      supabase,
      { p_branch: null, p_hours: 24 },
      healthy,
    );
    expect(fetchBiSessionQualityFromMenuEvents).not.toHaveBeenCalled();
    expect(result.total_sessions).toBe(12);
  });

  test("applyLiveSessionQualityFields does not change session totals", () => {
    const out = applyLiveSessionQualityFields(rollupAggregates, livePatch);
    expect(out.total_sessions).toBe(200);
    expect(out.funnel.qr_scans).toBe(200);
    expect(out.session_quality.engaged).toBe(4);
  });
});
