import { managementSessionAllowed } from "../unification/contracts";
import { defaultWorkspace, normalizeWorkspaceRole, workspacesForSession } from "./navigation";

test("a service PIN manager can open the floor and cannot open management OS", () => {
  const items = workspacesForSession({ audience: "service", role: "manager", mfaVerified: false });
  expect(items.map((item) => item.id)).toEqual([
    "reception", "floor", "waiter", "runner", "kitchen", "bar", "expediter", "cashier", "service-manager",
  ]);
  expect(items.some((item) => item.group === "Management")).toBe(false);
  expect(managementSessionAllowed({ audience: "service", role: "manager" })).toBe(false);
});

test("a waiter PIN sees the waiter workspace only", () => {
  expect(workspacesForSession({ audience: "service", role: "waiter" }).map((item) => item.id)).toEqual(["waiter"]);
  expect(defaultWorkspace("food_runner")).toBe("runner");
  expect(normalizeWorkspaceRole("host")).toBe("reception");
});

test("management OS requires a management session", () => {
  const denied = workspacesForSession({ audience: "management", role: "manager", mfaVerified: false });
  expect(denied.some((item) => item.id === "ask")).toBe(false);
  const allowed = workspacesForSession({ audience: "management", role: "manager", mfaVerified: true });
  expect(allowed.some((item) => item.id === "settings")).toBe(true);
  expect(allowed.find((item) => item.id === "inventory").view).toBe("inventory");
});
