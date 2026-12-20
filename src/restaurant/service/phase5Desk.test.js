import { fireEvent, render, screen, within } from "@testing-library/react";
import HostWorkspace from "./HostWorkspace";
import { VerifiedSeatsForm } from "./ReservationDesk";
import { serviceDateValue } from "./floorLayout";

const now = new Date(2026, 10, 19, 16, 0, 0);
const today = serviceDateValue(now);

function workspace(intelligence) {
  const state = {
    developmentDatabase: true,
    branchId: "khobar",
    revision: 1,
    guests: [
      { id: "g-nora", branchId: "khobar", name: "Nora", vip: true },
      { id: "g-hana", branchId: "khobar", name: "Hana", vip: false },
      { id: "g-sami", branchId: "khobar", name: "Sami", vip: false },
      { id: "g-lina", branchId: "khobar", name: "Lina", vip: false },
      { id: "g-omar", branchId: "khobar", name: "Omar", vip: false },
    ],
    tables: [
      { id: "khobar:12", branchId: "khobar", label: "12", status: "open", active: true, removed: false, floorId: "indoor", capacity: "operational", maxSeats: 4 },
      { id: "khobar:22", branchId: "khobar", label: "22", status: "open", active: true, removed: false, floorId: "indoor", capacity: "operational", maxSeats: 2 },
    ],
    reservations: [
      { id: "res-hana", branchId: "khobar", guestId: "g-hana", partySize: 2, date: today, time: "19:00", status: "booked", tableId: "khobar:12", durationMinutes: 90, source: null },
      { id: "res-lina", branchId: "khobar", guestId: "g-lina", partySize: 2, date: today, time: "19:30", status: "booked", tableId: "khobar:12", durationMinutes: 90, source: null },
      { id: "res-nora", branchId: "khobar", guestId: "g-nora", partySize: 2, date: today, time: "20:00", status: "arrived", tableId: "khobar:22", durationMinutes: 60, source: null },
      { id: "res-sami", branchId: "khobar", guestId: "g-sami", partySize: 4, date: today, time: "18:00", status: "seated", tableId: "khobar:22", durationMinutes: 90, source: null },
      { id: "res-open", branchId: "khobar", guestId: "g-omar", partySize: 2, date: today, time: "21:00", status: "booked", tableId: "khobar:22", durationMinutes: null, source: null },
    ],
    sessions: [],
    orders: [],
    bills: [],
    visits: [],
    waitlist: [
      { id: "wait-zara", name: "Zara", partySize: 2, status: "waiting", priority: null },
      { id: "wait-amir", name: "Amir", partySize: 3, status: "waiting", priority: null },
    ],
  };
  const layoutDoc = {
    activeId: "weekday",
    layouts: [{
      id: "weekday",
      name: "Weekday",
      tables: [
        { id: "khobar:12", label: "12", x: 10, y: 20, w: 4, h: 4, shape: "square", active: true },
        { id: "khobar:22", label: "22", x: 52, y: 54, w: 4, h: 4, shape: "square", active: true },
      ],
      shifts: [{ id: "dinner", label: "Dinner", start: "17:00", end: "21:00" }],
    }],
  };
  return render(
    <HostWorkspace
      restaurant={{ state }}
      dispatch={jest.fn()}
      report={jest.fn()}
      screen={{ waitlist: [], walkCards: {} }}
      setScreen={jest.fn()}
      currentTime={now.getTime()}
      onRole={jest.fn()}
      layoutDoc={layoutDoc}
      role="host"
      intelligence={intelligence}
    />,
  );
}

function transfer() {
  const store = {};
  return {
    setData: (key, value) => { store[key] = value; },
    getData: (key) => store[key] || "",
    effectAllowed: "move",
  };
}

test("the host timeline drops a saved duration, refuses a conflict, and leaves the floor in place", async () => {
  const intelligence = jest.fn(async (body) => {
    if (body.action === "reservationBoard") {
      return { ok: true, reservations: [], periods: [], waitlist: [], tables: [] };
    }
    if (body.action === "guestProfile") {
      return {
        ok: true,
        profile: {
          name: "Nora",
          visits: 1,
          noShows: 0,
          phone: null,
          spendStatus: "hidden",
          recorded: { allergies: "sesame" },
          reservations: [],
          inferredDishes: [],
          inferredLabel: "inferred_from_orders",
        },
      };
    }
    if (body.action === "changeReservation") return { ok: true, time: body.time, durationMinutes: body.durationMinutes };
    if (body.action === "saveReservationDuration") return { ok: true, time: body.time, durationMinutes: body.durationMinutes, durationAudit: "recorded" };
    if (body.action === "setReservationSource") return { ok: true, source: body.source };
    if (body.action === "createServicePeriod") return { ok: true, id: "period-test", name: body.name, startsAt: body.startsAt, endsAt: body.endsAt, active: body.active === true };
    if (body.action === "setWaitlistPriority") return { ok: true, id: body.id, priority: body.priority, reordered: false };
    if (body.action === "saveGuestFacts") return { ok: true, profile: { name: "Nora", spendStatus: "hidden", recorded: {}, reservations: [], inferredDishes: [] } };
    return { ok: false, reason: "not_found" };
  });
  workspace(intelligence);
  expect(screen.getByRole("button", { name: /Table 22/ }).getAttribute("data-x")).toBe("52");
  expect(screen.getByTestId("vip-arrival")).toHaveTextContent("VIP arrival");

  fireEvent.click(screen.getByRole("button", { name: "Timeline" }));
  expect(screen.getByRole("button", { name: /Move Sami/ })).toHaveAttribute("draggable", "false");
  expect(screen.getByRole("button", { name: /Move Omar from 21:00/ })).toHaveTextContent("Duration not recorded");
  expect(screen.getByRole("button", { name: /Move Omar from 21:00/ })).toHaveAttribute("draggable", "false");

  const hana = screen.getByRole("button", { name: /Move Hana from 19:00/ });
  const blocked = transfer();
  fireEvent.dragStart(hana, { dataTransfer: blocked });
  fireEvent.drop(screen.getByRole("button", { name: "Drop reservation at 19:15" }), { dataTransfer: blocked });
  expect(intelligence.mock.calls.some((call) => call[0].action === "changeReservation")).toBe(false);
  expect(await screen.findByRole("status")).toHaveTextContent("table_conflict");

  const moved = transfer();
  fireEvent.dragStart(hana, { dataTransfer: moved });
  fireEvent.drop(screen.getByRole("button", { name: "Drop reservation at 17:00" }), { dataTransfer: moved });
  expect(await screen.findByRole("status")).toHaveTextContent("Reservation time saved at 17:00.");
  const change = intelligence.mock.calls.map((call) => call[0]).find((body) => body.action === "changeReservation");
  expect(change).toMatchObject({ reservationId: "res-hana", time: "17:00", durationMinutes: 90 });

  fireEvent.click(screen.getByRole("button", { name: /Hana · 2 · Booked/ }));
  expect(await screen.findByDisplayValue("sesame")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Duration in minutes"), { target: { value: "60" } });
  fireEvent.click(screen.getByRole("button", { name: "Save duration" }));
  expect(await screen.findByText("Duration saved.")).toBeInTheDocument();
  expect(intelligence.mock.calls.map((call) => call[0]).some((body) => body.action === "saveReservationDuration" && body.durationMinutes === 60)).toBe(true);
  fireEvent.change(screen.getByLabelText("Reservation source choice"), { target: { value: "phone" } });
  fireEvent.click(screen.getByRole("button", { name: "Save source" }));
  expect(await screen.findByText("Reservation source saved.")).toBeInTheDocument();
  expect(intelligence.mock.calls.map((call) => call[0]).some((body) => body.action === "setReservationSource" && body.source === "phone")).toBe(true);

  fireEvent.change(screen.getByLabelText("Allergies"), { target: { value: "sesame" } });
  fireEvent.click(screen.getByRole("button", { name: "Save guest profile" }));
  expect(await screen.findByText("Guest profile saved.")).toBeInTheDocument();
  const savedGuest = intelligence.mock.calls.map((call) => call[0]).filter((body) => body.action === "saveGuestFacts").at(-1);
  expect(savedGuest.allergies).toBe("sesame");
  expect(savedGuest.managementNotes).toBeUndefined();
  expect(screen.queryByLabelText("Management notes")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Pacing" }));
  fireEvent.click(screen.getByRole("button", { name: "Create service period" }));
  expect(intelligence.mock.calls.some((call) => call[0].action === "createServicePeriod")).toBe(false);
  fireEvent.change(screen.getByLabelText("Period name"), { target: { value: "Dinner service" } });
  fireEvent.change(screen.getByLabelText("Period starts"), { target: { value: "17:00" } });
  fireEvent.change(screen.getByLabelText("Period ends"), { target: { value: "19:30" } });
  fireEvent.click(screen.getByRole("button", { name: "Create service period" }));
  expect(await screen.findByText(/Named service periods: Dinner service 17:00–19:30/)).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: /Waiting list/ }));
  const waiting = screen.getByRole("region", { name: "Screen-only waiting list" });
  const rows = within(waiting).getAllByRole("listitem");
  expect(rows[0]).toHaveTextContent("Zara");
  expect(rows[1]).toHaveTextContent("Amir");
  fireEvent.change(within(rows[1]).getByRole("textbox", { name: "Priority for Amir" }), { target: { value: "0" } });
  fireEvent.click(within(rows[1]).getByRole("button", { name: "Save priority" }));
  expect(await screen.findByText("Priority 0 saved.")).toBeInTheDocument();
  expect(intelligence.mock.calls.map((call) => call[0]).some((body) => body.action === "setWaitlistPriority" && body.priority === 0)).toBe(true);
  const after = within(waiting).getAllByRole("listitem");
  expect(after[0]).toHaveTextContent("Zara");
  expect(after[0]).toHaveTextContent("Priority not recorded");
  expect(after[1]).toHaveTextContent("Priority 0");

  fireEvent.click(screen.getByRole("button", { name: "Floor" }));
  expect(screen.getByRole("button", { name: /Table 22/ }).getAttribute("data-x")).toBe("52");
});

test("verified seats are saved only from the number a manager types", () => {
  const onSubmit = jest.fn();
  render(
    <VerifiedSeatsForm
      tables={[{ id: "khobar:12", label: "12", capacity: "operational", maxSeats: 4 }]}
      role="manager"
      onSubmit={onSubmit}
    />,
  );
  fireEvent.change(screen.getByLabelText("Table for verified seats"), { target: { value: "khobar:12" } });
  expect(screen.getByLabelText("Verified seats")).toHaveValue("");
  expect(screen.getByText(/Operational estimate 4/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Save verified seats" }));
  expect(onSubmit.mock.calls[0][0].body).toBeUndefined();
  expect(onSubmit.mock.calls[0][0].copiesOperationalEstimate).toBe(false);
  fireEvent.change(screen.getByLabelText("Verified seats"), { target: { value: "6" } });
  fireEvent.click(screen.getByRole("button", { name: "Save verified seats" }));
  expect(onSubmit.mock.calls[1][0].body).toEqual({ action: "setVerifiedSeats", tableId: "khobar:12", seats: 6 });
});
