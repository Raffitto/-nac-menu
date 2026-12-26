import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import googlePlaces, { resetRateLimitStore } from "../netlify/functions/google-places.mjs";

const origFetch = globalThis.fetch;
const origEnv = {
  SUPABASE_URL: process.env.SUPABASE_URL,
  SUPABASE_ANON_KEY: process.env.SUPABASE_ANON_KEY,
  REACT_APP_SUPABASE_URL: process.env.REACT_APP_SUPABASE_URL,
  REACT_APP_SUPABASE_ANON_KEY: process.env.REACT_APP_SUPABASE_ANON_KEY,
  GOOGLE_PLACES_API_KEY: process.env.GOOGLE_PLACES_API_KEY,
};

afterEach(() => {
  globalThis.fetch = origFetch;
  resetRateLimitStore();
  for (const [k, v] of Object.entries(origEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
});

const VALID_JWT = "aaa.bbb.ccc";
const VALID_PLACE_ID = "ChIJ6UtqtvXvST4RScfi318vUrI";

function setupAuthEnv() {
  process.env.REACT_APP_SUPABASE_URL = "https://example.supabase.co";
  process.env.REACT_APP_SUPABASE_ANON_KEY = "public-anon-key";
}

test("rejects unauthenticated requests with 401", async () => {
  setupAuthEnv();
  const res = await googlePlaces(new Request(`https://nac-os.netlify.app/.netlify/functions/google-places?placeId=${VALID_PLACE_ID}`));
  assert.equal(res.status, 401);
  const body = await res.json();
  assert.equal(body.ok, false);
});

test("rejects invalid bearer token with 401", async () => {
  setupAuthEnv();
  globalThis.fetch = async () => new Response(JSON.stringify({ message: "invalid" }), { status: 401 });
  const res = await googlePlaces(
    new Request(`https://nac-os.netlify.app/.netlify/functions/google-places?placeId=${VALID_PLACE_ID}`, {
      headers: { Authorization: `Bearer ${VALID_JWT}` },
    }),
  );
  assert.equal(res.status, 401);
});

test("returns 503 unavailable when GOOGLE_PLACES_API_KEY is not configured", async () => {
  setupAuthEnv();
  delete process.env.GOOGLE_PLACES_API_KEY;
  globalThis.fetch = async (url) => {
    assert.match(String(url), /\/auth\/v1\/user$/);
    return Response.json({ id: "user-1", email: "staff@nac.sa" }, { status: 200 });
  };
  const res = await googlePlaces(
    new Request(`https://nac-os.netlify.app/.netlify/functions/google-places?placeId=${VALID_PLACE_ID}`, {
      headers: { Authorization: `Bearer ${VALID_JWT}` },
    }),
  );
  assert.equal(res.status, 503);
  const body = await res.json();
  assert.equal(body.ok, false);
  assert.equal(body.unavailable, true);
  assert.equal(body.reason, "google_places_unconfigured");
});

test("validates action and placeId strictly and proxies allowlisted details without leaking key", async () => {
  setupAuthEnv();
  process.env.GOOGLE_PLACES_API_KEY = "server-secret-test-key";
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), headers: init?.headers });
    if (String(url).endsWith("/auth/v1/user")) {
      return Response.json({ id: "user-2", email: "gm@nac.sa" }, { status: 200 });
    }
    return Response.json(
      { displayName: { text: "NAC Al Khobar" }, rating: 4.6, userRatingCount: 1234 },
      { status: 200 },
    );
  };

  // Reject bad placeId (SSRF / path traversal)
  const badRes = await googlePlaces(
    new Request("https://nac-os.netlify.app/.netlify/functions/google-places?placeId=../evil", {
      headers: { Authorization: `Bearer ${VALID_JWT}` },
    }),
  );
  assert.equal(badRes.status, 400);

  // Reject unsupported action
  const badAction = await googlePlaces(
    new Request(`https://nac-os.netlify.app/.netlify/functions/google-places?action=search&placeId=${VALID_PLACE_ID}`, {
      headers: { Authorization: `Bearer ${VALID_JWT}` },
    }),
  );
  assert.equal(badAction.status, 400);

  // Allowlisted details request succeeds
  const okRes = await googlePlaces(
    new Request(`https://nac-os.netlify.app/.netlify/functions/google-places?action=details&placeId=${VALID_PLACE_ID}`, {
      headers: { Authorization: `Bearer ${VALID_JWT}` },
    }),
  );
  assert.equal(okRes.status, 200);
  const text = await okRes.text();
  assert.equal(text.includes("server-secret-test-key"), false);
  const body = JSON.parse(text);
  assert.equal(body.ok, true);
  assert.equal(body.rating, 4.6);
  assert.equal(body.totalReviews, 1234);
  assert.equal(body.displayName, "NAC Al Khobar");
  const googleCall = calls.find((c) => c.url.startsWith("https://places.googleapis.com/v1/places/"));
  assert.ok(googleCall);
  assert.equal(googleCall.headers["X-Goog-Api-Key"], "server-secret-test-key");
});

test("enforces per-user rate limiting with HTTP 429", async () => {
  setupAuthEnv();
  delete process.env.GOOGLE_PLACES_API_KEY;
  globalThis.fetch = async () => Response.json({ id: "rate-user", email: "r@nac.sa" }, { status: 200 });

  for (let i = 0; i < 30; i++) {
    const res = await googlePlaces(
      new Request(`https://nac-os.netlify.app/.netlify/functions/google-places?placeId=${VALID_PLACE_ID}`, {
        headers: { Authorization: `Bearer ${VALID_JWT}` },
      }),
    );
    assert.equal(res.status, 503);
  }

  const limited = await googlePlaces(
    new Request(`https://nac-os.netlify.app/.netlify/functions/google-places?placeId=${VALID_PLACE_ID}`, {
      headers: { Authorization: `Bearer ${VALID_JWT}` },
    }),
  );
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get("retry-after")) >= 1);
});
