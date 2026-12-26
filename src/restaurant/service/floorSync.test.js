import { act, fireEvent, render, waitFor, within } from "@testing-library/react";
import { devAct, devState } from "../devApi/client";
import { createClient } from "@supabase/supabase-js";
import { serviceBroadcastRequest, serviceChangePatch } from "../devApi/serviceBroadcast";
import { defaultLayoutDocument, saveLayoutDocument } from "./layoutDocument";
import ServiceShell from "./ServiceShell";

jest.mock("@supabase/supabase-js", () => ({ createClient: jest.fn() }));
jest.mock("../devApi/client", () => ({
  devToken: () => "fixture",
  devRealtimeConfig: async () => ({ ok: true, url: "https://fixture.invalid", anonKey: "fixture" }),
  devIntelligence: async () => ({ ok: true, available: false }),
  devJson: async () => ({ ok: false }),
  devState: jest.fn(),
  devAct: jest.fn(),
  devListen: () => () => {},
  setRestaurantBranch: jest.fn(),
}));
jest.mock("../devApi/endpoint", () => ({
  restaurantApiBase: () => "https://fixture.invalid",
  usesHostedRestaurantAuth: () => true,
}));

afterEach(() => localStorage.clear());

function geometry(root) {
  return [...root.querySelectorAll(".kh-table")].map((node) => [
    node.dataset.label, node.dataset.zone, node.style.left, node.style.top, node.dataset.status,
  ]);
}

test("one manager save and a separate hold reach three mounted desks, including after reconnect", async () => {
  const channels = new Set();
  createClient.mockImplementation(() => ({
    channel: (topic) => ({
      topic,
      on(type, filter, callback) {
        if (type === "broadcast" && filter.event === "service") this.receive = callback;
      },
      subscribe(callback) {
        this.status = callback;
        channels.add(this);
      },
    }),
    removeChannel: (channel) => channels.delete(channel),
  }));
  const plan = defaultLayoutDocument();
  const tables = plan.layouts[0].tables.map(({ id, label, zone }) => ({
    id, label, floorId: zone, status: "open", active: true,
  }));
  Object.assign(tables.find((t) => t.label === "22"), { status: "occupied", sessionId: "s22" });
  let state = {
    branchId: "khobar", developmentDatabase: true, revision: 1, tables, layouts: [],
    guests: [], reservations: [], tickets: [],
    sessions: [{ id: "s22", tableId: "khobar:22", status: "open" }],
    orders: [{ id: "o22", sessionId: "s22", items: [{ id: "i22", name: "Test plate", quantity: 1, linePrice: 45 }] }],
    bills: [{ id: "b22", sessionId: "s22", total: 45, status: "open" }],
    payments: [], visits: [], waitlist: [], adjustments: [], stations: [], floors: [],
  };
  const snapshot = (role) => ({ ok: true, state, revision: state.revision, role, audience: role === "manager" ? "management" : "service", mfaVerified: role === "manager" });
  function broadcast(action, branch = "khobar") {
    const patch = serviceChangePatch(action);
    expect(patch).toEqual({ floorChanged: true });
    const { init } = serviceBroadcastRequest("https://fixture.invalid", "fixture", branch, patch);
    const [message] = JSON.parse(init.body).messages;
    channels.forEach((channel) => {
      if (channel.topic === message.topic) channel.receive(message);
    });
  }
  devAct.mockImplementation(async (action, payload, revision) => {
    if (action === "stockBoard") return { ok: true, rows: [] };
    expect(revision).toBe(state.revision);
    if (action === "saveLayout") {
      state = { ...state, layouts: [{ status: "published", document: payload.document }] };
    } else {
      expect(action).toBe("setTableHold");
      state = { ...state, tables: tables.map((t) => t.id === payload[0] ? { ...t, status: payload[1] } : t) };
    }
    state = { ...state, revision: revision + 1 };
    broadcast(action);
    return snapshot("manager");
  });

  plan.layouts[0].tables[0].x = 99;
  saveLayoutDocument(localStorage, plan);
  const desks = [];
  for (const role of ["host", "waiter", "cashier", "manager"]) {
    devState.mockImplementation(async () => snapshot(role));
    const { container } = render(<ServiceShell databaseMode storage={localStorage} />);
    await waitFor(() => expect(container.querySelector("[data-role]")).toHaveAttribute("data-role", role));
    if (role !== "manager") {
      await within(container).findByTestId("service-floor");
      desks.push(container);
      expect(within(container).queryByText("Edit Floor Plan")).toBeNull();
    }
  }
  await waitFor(() => expect(channels.size).toBe(4));
  const manager = within(document.querySelector('[data-role="manager"]'));
  const marker = (desk) => desk.querySelector('.kh-table[data-label="12"]');
  const originals = desks.map(marker);
  const check = (left, status) => desks.forEach((desk, i) => {
    expect(marker(desk)).toBe(originals[i]);
    expect(marker(desk).dataset.x).toBe(left);
    expect(marker(desk).dataset.status).toBe(status);
    expect(geometry(desk)).toEqual(geometry(desks[0]));
    expect(desk.querySelector(".kh-table").dataset.x).toBe("8");
  });
  check("8", "open");
  devState.mockClear();
  broadcast("setTableHold", "riyadh");
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 120)); });
  expect(devState).not.toHaveBeenCalled();
  const writes = () => devAct.mock.calls.filter(([action]) => action !== "stockBoard").map(([action]) => action);
  fireEvent.click(manager.getByText("Edit Floor Plan"));
  const table = manager.getByRole("button", { name: /Table 12\b/ });
  fireEvent.click(table);
  fireEvent.keyDown(table, { key: "ArrowRight" });
  fireEvent.click(manager.getByText("Save draft"));
  expect(writes()).toEqual([]);
  fireEvent.click(manager.getByText("Save layout"));
  await waitFor(() => check("12", "open"));
  fireEvent.click(manager.getByText("Mark for cleaning"));
  await waitFor(() => check("12", "cleaning"));
  expect(writes()).toEqual(["saveLayout", "setTableHold"]);
  devState.mockClear();
  state = { ...state, tables };
  channels.forEach((channel) => channel.status("SUBSCRIBED"));
  await waitFor(() => check("12", "open"));
  expect(devState.mock.calls.every(([revision]) => revision === undefined)).toBe(true);

  const cashier = desks[2];
  fireEvent.click(cashier.querySelector('.kh-table[data-label="22"]'));
  const ticket = within(cashier).getByLabelText("Bill ticket");
  expect(ticket).toHaveTextContent("Test plate");
  state = { ...state, revision: 4, layouts: [] };
  broadcast("saveLayout");
  await waitFor(() => expect(marker(desks[0]).dataset.x).toBe("8"));
  await waitFor(() => expect(cashier.querySelector("[data-role]")).toHaveAttribute("data-revision", "4"));
  expect(within(cashier).getByLabelText("Bill ticket")).toBe(ticket);
  expect(ticket).toHaveTextContent("Test plate");
});

test("hydrated service PIN manager can manage table state but cannot open the layout editor", async () => {
  const plan = defaultLayoutDocument();
  const tables = plan.layouts[0].tables.map(({ id, label, zone }) => ({
    id, label, floorId: zone, status: "open", active: true,
  }));
  const state = {
    branchId: "khobar", developmentDatabase: true, revision: 1, tables, layouts: [],
    guests: [], reservations: [], tickets: [], sessions: [], orders: [], bills: [],
    payments: [], visits: [], waitlist: [], adjustments: [], stations: [], floors: [],
  };
  devState.mockResolvedValue({ ok: true, state, revision: 1, role: "manager", audience: "service", mfaVerified: false });
  devAct.mockClear();
  devAct.mockResolvedValue({ ok: true, state, revision: 1 });
  const { container } = render(<ServiceShell databaseMode storage={localStorage} />);
  const screen = within(container);
  await waitFor(() => expect(container.querySelector("[data-role]")).toHaveAttribute("data-role", "manager"));
  expect(screen.queryByText("Edit Floor Plan")).toBeNull();
  expect(screen.queryByText("Save layout")).toBeNull();
  fireEvent.change(await screen.findByLabelText("Table to update"), { target: { value: "khobar:45" } });
  fireEvent.click(screen.getByText("Mark for cleaning"));
  await waitFor(() => expect(devAct).toHaveBeenCalledWith("setTableHold", ["khobar:45", "cleaning"], 1));
  expect(devAct.mock.calls.some(([action]) => action === "saveLayout")).toBe(false);
  fireEvent.click(screen.getByText("Open host floor"));
  expect(container.querySelector("[data-role]")).toHaveAttribute("data-role", "manager");
  expect(screen.queryByText("Edit Floor Plan")).toBeNull();
});

test("management manager without MFA cannot open the floor editor", async () => {
  devState.mockResolvedValue({ ok: true, state: {
    branchId: "khobar", developmentDatabase: true, revision: 1,
    tables: [], layouts: [], guests: [], reservations: [], tickets: [], sessions: [],
    orders: [], bills: [], payments: [], visits: [], waitlist: [], adjustments: [], stations: [], floors: [],
  }, revision: 1, role: "manager", audience: "management", mfaVerified: false });
  devAct.mockResolvedValue({ ok: true, rows: [] });
  const { container } = render(<ServiceShell databaseMode storage={localStorage} />);
  await waitFor(() => expect(container.querySelector("[data-role]")).toHaveAttribute("data-role", "manager"));
  expect(within(container).queryByText("Edit Floor Plan")).toBeNull();
});
