import { managementSessionAllowed } from "../unification/contracts";

/** Grouped destinations. Management OS stays on the existing admin views. */

const SERVICE = Object.freeze([
  Object.freeze({ id: "reception", group: "Service", label: "Reception", roles: ["reception", "supervisor", "manager", "administrator"] }),
  Object.freeze({ id: "floor", group: "Service", label: "Floor", roles: ["reception", "supervisor", "manager", "administrator"] }),
  Object.freeze({ id: "waiter", group: "Service", label: "Waiter POS", roles: ["waiter", "supervisor", "manager", "administrator"] }),
  Object.freeze({ id: "runner", group: "Service", label: "Runner", roles: ["runner", "supervisor", "manager", "administrator"] }),
  Object.freeze({ id: "kitchen", group: "Production", label: "Kitchen", roles: ["kitchen", "supervisor", "manager", "administrator"] }),
  Object.freeze({ id: "bar", group: "Production", label: "Bar", roles: ["bar", "supervisor", "manager", "administrator"] }),
  Object.freeze({ id: "expediter", group: "Production", label: "Expediter", roles: ["kitchen", "supervisor", "manager", "administrator"] }),
  Object.freeze({ id: "cashier", group: "Settlement", label: "Cashier", roles: ["cashier", "supervisor", "manager", "administrator"] }),
  Object.freeze({ id: "service-manager", group: "Service", label: "Restaurant manager", roles: ["supervisor", "manager", "administrator"] }),
]);

const MANAGEMENT = Object.freeze([
  Object.freeze({ id: "overview", group: "Management", label: "Overview", view: "overview" }),
  Object.freeze({ id: "guest-crm", group: "Management", label: "Guest CRM", view: "intelligence" }),
  Object.freeze({ id: "menu", group: "Management", label: "Menu and catalogue", view: "menu" }),
  Object.freeze({ id: "inventory", group: "Management", label: "Inventory", view: "inventory" }),
  Object.freeze({ id: "haccp", group: "Management", label: "HACCP", view: "food-bible" }),
  Object.freeze({ id: "operations", group: "Management", label: "Operations", view: "intelligence" }),
  Object.freeze({ id: "analytics", group: "Management", label: "Analytics", view: "reports" }),
  Object.freeze({ id: "ask", group: "Management", label: "Ask NAC", view: "intelligence" }),
  Object.freeze({ id: "settings", group: "Management", label: "Settings", view: "settings" }),
]);

const MANAGEMENT_ROLES = new Set(["manager", "administrator"]);

export function normalizeWorkspaceRole(role) {
  if (role === "host") return "reception";
  if (role === "food_runner") return "runner";
  if (role === "barista") return "bar";
  if (role === "chef") return "kitchen";
  return role || "";
}

export function defaultWorkspace(role) {
  const normalized = normalizeWorkspaceRole(role);
  if (normalized === "waiter") return "waiter";
  if (normalized === "runner") return "runner";
  if (normalized === "kitchen") return "kitchen";
  if (normalized === "bar") return "bar";
  if (normalized === "cashier") return "cashier";
  if (normalized === "supervisor" || normalized === "manager" || normalized === "administrator") return "service-manager";
  return "reception";
}

export function managementHref(view) {
  return `/?view=${encodeURIComponent(view || "overview")}`;
}

export function workspacesForSession(session = {}) {
  const role = normalizeWorkspaceRole(session.role);
  const service = SERVICE.filter((item) => item.roles.includes(role));
  const management = managementSessionAllowed(session) && MANAGEMENT_ROLES.has(role) ? MANAGEMENT : [];
  return [...service, ...management];
}

export function workspaceGroups(items) {
  const groups = [];
  for (const item of items) {
    let group = groups.find((row) => row.label === item.group);
    if (!group) {
      group = { label: item.group, items: [] };
      groups.push(group);
    }
    group.items.push(item);
  }
  return groups;
}
