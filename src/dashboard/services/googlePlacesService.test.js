import {
  clearGooglePlacesCache,
  getGooglePlaceMetrics,
} from "./googlePlacesService";

jest.mock("../../lib/supabase", () => ({
  supabase: {
    auth: {
      getSession: jest.fn(),
    },
  },
}));

const { supabase } = require("../../lib/supabase");

describe("googlePlacesService (server-side proxy)", () => {
  const origFetch = global.fetch;

  beforeEach(() => {
    clearGooglePlacesCache();
    jest.clearAllMocks();
  });

  afterAll(() => {
    global.fetch = origFetch;
  });

  test("returns unavailable (null metrics, never 0) when server proxy reports unconfigured (503)", async () => {
    supabase.auth.getSession.mockResolvedValue({
      data: { session: { access_token: "test-jwt-token" } },
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        ok: false,
        unavailable: true,
        reason: "google_places_unconfigured",
        message: "Google Places live metrics are currently unavailable.",
      }),
    });

    const result = await getGooglePlaceMetrics("ChIJ6UtqtvXvST4RScfi318vUrI");
    expect(global.fetch).toHaveBeenCalledWith(
      "/.netlify/functions/google-places?action=details&placeId=ChIJ6UtqtvXvST4RScfi318vUrI",
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({ Authorization: "Bearer test-jwt-token" }),
      }),
    );
    expect(result.rating).toBeNull();
    expect(result.totalReviews).toBeNull();
    expect(result.unavailable).toBe(true);
    expect(result.error).toBe("google_places_unconfigured");
  });

  test("returns auth_required unavailable state when user is not signed in", async () => {
    supabase.auth.getSession.mockResolvedValue({ data: { session: null } });
    global.fetch = jest.fn();

    const result = await getGooglePlaceMetrics("ChIJ6UtqtvXvST4RScfi318vUrI");
    expect(global.fetch).not.toHaveBeenCalled();
    expect(result.rating).toBeNull();
    expect(result.totalReviews).toBeNull();
    expect(result.error).toBe("auth_required");
  });

  test("returns live metrics from authenticated server proxy when configured", async () => {
    supabase.auth.getSession.mockResolvedValue({
      data: { session: { access_token: "live-jwt-token" } },
    });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        unavailable: false,
        placeId: "ChIJ6UtqtvXvST4RScfi318vUrI",
        rating: 4.7,
        totalReviews: 980,
        displayName: "NAC Al Khobar",
      }),
    });

    const result = await getGooglePlaceMetrics("ChIJ6UtqtvXvST4RScfi318vUrI");
    expect(result.rating).toBe(4.7);
    expect(result.totalReviews).toBe(980);
    expect(result.displayName).toBe("NAC Al Khobar");
    expect(result.unavailable).toBe(false);
    expect(result.error).toBeNull();
  });
});
