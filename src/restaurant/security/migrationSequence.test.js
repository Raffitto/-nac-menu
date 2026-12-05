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
  expect(order.steps).toHaveLength(46);
  expect(order.steps[34].source).toContain("phase616-closed-session-order.sql");
  expect(order.steps[35].source).toContain("phase617-integrity.sql");
  expect(order.steps[36].source).toContain("phase618-service-reliability.sql");
  expect(order.steps[37].source).toContain("phase620-staging-consumption.sql");
  expect(order.steps[38].source).toContain("phase619-api-allowlist.sql");
  expect(order.steps[39].source).toContain("phase621-unrouted-cancel.sql");
  expect(order.steps[40].source).toContain("phase622-khobar-bar.sql");
  expect(order.steps[41].source).toContain("phase623-ingredient-mapping-proposals.sql");
  expect(order.steps[42].source).toContain("phase624-affogato-handoff.sql");
  expect(order.steps[43].source).toContain("phase625-recall-rpc.sql");
  expect(order.steps[44].source).toContain("phase626-status-transition-guards.sql");
  expect(order.steps[45].source).toContain("phase627-definer-execute.sql");
  const phase627 = fs.readFileSync(path.resolve("scripts/local-restaurant/phase627-definer-execute.sql"), "utf8");
  expect(phase627).toContain("revoke execute on function");
  expect(phase627).toContain("proname not like 'restaurant_%'");
  expect(phase627).toContain("grant execute on function public.nac_auth_email() to nac_restaurant_api");
  expect(phase627).toContain("grant execute on function public.nac_normalize_branch_id(text) to nac_restaurant_api");
  expect(phase627).not.toMatch(/\bto public\b/i);
  expect(phase627).not.toMatch(/\bto anon\b/i);
  expect(phase627).not.toMatch(/\bto authenticated\b/i);
  const phase626 = fs.readFileSync(path.resolve("scripts/local-restaurant/phase626-status-transition-guards.sql"), "utf8");
  expect(phase626).toContain("transition_not_allowed");
  expect(phase626).toContain("bill_finalized");
  expect(phase626).toContain("session_not_open");
  expect(phase626).toContain("for update");
  expect(fs.readFileSync(path.resolve("scripts/local-restaurant/phase621-unrouted-cancel.sql"), "utf8")).toContain("p_status <> 'cancelled'");
  const phase618 = fs.readFileSync(path.resolve("scripts/local-restaurant/phase618-service-reliability.sql"), "utf8");
  expect(phase618).toContain("booked_on date");
  expect(phase618).toContain("restaurant-covers:");
  const phase619 = fs.readFileSync(path.resolve("scripts/local-restaurant/phase619-api-allowlist.sql"), "utf8");
  expect(phase619).not.toMatch(/delivered_at,\s*delivered_by,\s*status,\s*status_at/);
  const phase625 = fs.readFileSync(path.resolve("scripts/local-restaurant/phase625-recall-rpc.sql"), "utf8");
  expect(phase625).toContain("restaurant_recall_order_item(p_item_id uuid)");
  expect(phase625).toContain("revoke update (status, status_at, collected_at, collected_by, delivered_at, delivered_by) on public.restaurant_order_items from nac_restaurant_api");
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
