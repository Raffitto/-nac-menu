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
  expect(order.steps).toHaveLength(29);
  expect(order.steps[3].source).toBe("scripts/local-restaurant/discountRequest.sql");
  expect(order.steps[5].source).toBe("scripts/local-restaurant/guestArrival.sql");
  expect(order.steps[11].source).toBe("scripts/local-restaurant/phase3.sql");
  expect(order.appliedToProduction).toBe(false);
});
