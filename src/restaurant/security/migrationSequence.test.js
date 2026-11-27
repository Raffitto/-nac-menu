import fs from "fs";
import path from "path";

test("discount requests are terminated and the join expiry column exists before its lookup", () => {
  const discount = fs.readFileSync(path.resolve("scripts/local-restaurant/discountRequest.sql"), "utf8");
  const arrival = fs.readFileSync(path.resolve("scripts/local-restaurant/guestArrival.sql"), "utf8");
  const phase3 = fs.readFileSync(path.resolve("scripts/local-restaurant/phase3.sql"), "utf8");
  const order = JSON.parse(fs.readFileSync(path.resolve("staging/restaurant-migrations/order.json"), "utf8"));
  expect(discount.match(/\$function\$;/g)).toHaveLength(2);
  const columnAt = arrival.indexOf("add column if not exists join_code_expires_at");
  const lookupAt = arrival.indexOf("join_code_expires_at is null");
  expect(columnAt).toBeGreaterThan(-1);
  expect(columnAt).toBeLessThan(lookupAt);
  expect(phase3).toContain("add column if not exists join_code_expires_at");
  expect(order.steps).toHaveLength(39);
  expect(order.steps[34].source).toContain("phase616-closed-session-order.sql");
  expect(order.steps[35].source).toContain("phase617-integrity.sql");
  expect(order.steps[36].source).toContain("phase618-service-reliability.sql");
  expect(order.steps[37].source).toContain("phase620-staging-consumption.sql");
  expect(order.steps[38].source).toContain("phase619-api-allowlist.sql");
  const devAccess = fs.readFileSync(
    process.env.LOCAL_RESTAURANT_MIGRATIONS
      ? `${process.env.LOCAL_RESTAURANT_MIGRATIONS}/20261109211000_restaurant_dev_access.sql`
      : "/Users/raffiazarian/Desktop/nac-reservations-persistence/supabase/migrations/20261109211000_restaurant_dev_access.sql",
    "utf8",
  );
  expect(devAccess).not.toContain("grant select on all tables in schema public");
  expect(devAccess).not.toContain("grant execute on all functions in schema public");
  expect(fs.readFileSync(path.resolve("scripts/local-restaurant/phase615-refund-idempotency.sql"), "utf8")).toContain("idempotency_conflict");
  expect(fs.readFileSync(path.resolve("scripts/local-restaurant/phase613-audit-attribution.sql"), "utf8")).toContain("sign_in_required");
  expect(fs.readFileSync(path.resolve("scripts/local-restaurant/phase614-close-audit.sql"), "utf8")).toContain("resulting_state");
  expect(order.steps[29].source).toBe("scripts/local-restaurant/phase611-khobar-service-day.sql");
  expect(order.steps[30].source).toContain("phase612-drawer-audit.sql");
  const boundary = fs.readFileSync(path.resolve("scripts/local-restaurant/phase611-khobar-service-day.sql"), "utf8");
  expect(boundary).toContain("'khobar'");
  expect(boundary).toContain("06:00");
  expect(boundary).not.toMatch(/'riyadh'|'jeddah'|'hettin'/);
  expect(fs.readFileSync(path.resolve("scripts/local-restaurant/phase612-drawer-audit.sql"), "utf8")).toContain("'drawer_entry'");
  expect(order.steps[3].source).toBe("scripts/local-restaurant/discountRequest.sql");
  expect(order.steps[5].source).toBe("scripts/local-restaurant/guestArrival.sql");
  expect(order.steps[11].source).toBe("scripts/local-restaurant/phase3.sql");
  expect(order.appliedToProduction).toBe(false);
});
