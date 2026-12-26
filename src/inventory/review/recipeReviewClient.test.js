import { loadRecipeReview } from "./recipeReviewClient";
import { supabase } from "../../lib/supabase";

jest.mock("../../lib/supabase", () => ({
  supabase: { auth: { getSession: jest.fn() } },
}));

test("the browser sends only its session token", async () => {
  supabase.auth.getSession.mockResolvedValue({ data: { session: { access_token: "session-token" } } });
  const fetchImpl = jest.fn(async () => ({
    ok: true,
    json: async () => ({ reviewable: [], blocked: [], approvedForConsumption: false }),
  }));
  await loadRecipeReview(fetchImpl);
  expect(fetchImpl).toHaveBeenCalledWith("/.netlify/functions/recipe-review", {
    method: "GET",
    headers: { authorization: "Bearer session-token" },
  });
});

test("a missing session does not call the review function", async () => {
  supabase.auth.getSession.mockResolvedValue({ data: { session: null } });
  const fetchImpl = jest.fn();
  const result = await loadRecipeReview(fetchImpl);
  expect(result).toEqual({ ok: false, status: 401, reason: "session_missing" });
  expect(fetchImpl).not.toHaveBeenCalled();
});
