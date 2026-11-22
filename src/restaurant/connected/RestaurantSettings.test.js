import { act, fireEvent, render, screen } from "@testing-library/react";
import RestaurantSettings from "./RestaurantSettings";
import StaffApp from "./StaffApp";

const empty = { ok: true, empty: true, settings: {}, periods: [], templates: [] };

test("empty restaurant configuration shows NAC locked and the currency and tax reasons", () => {
  render(<RestaurantSettings state={empty} />);
  expect(screen.getByText("No branch settings are saved.")).toBeInTheDocument();
  expect(screen.getByText("No service-day boundary is configured for this branch.")).toBeInTheDocument();
  expect(screen.getByLabelText("Restaurant display name")).toHaveValue("NAC");
  expect(screen.getByLabelText("Restaurant display name")).toBeDisabled();
  expect(screen.getByTestId("currency-lock")).toHaveTextContent("nac_configuration_locked");
  expect(screen.getByTestId("tax-lock")).toHaveTextContent("tax_change_not_effective_dated");
  expect(screen.getByText("No service periods are configured.")).toBeInTheDocument();
  expect(screen.getByText(/VIP arrival: not stored/)).toBeInTheDocument();
  expect(screen.getByText(/Financial templates are rejected/)).toBeInTheDocument();
});

test("saved restaurant configuration lists settings and an inactive service period", () => {
  render(<RestaurantSettings state={{
    ok: true,
    empty: false,
    settings: {
      logo_color: "#112233",
      language: "ar",
      timezone: "Asia/Riyadh",
      preparation_threshold_minutes: 15,
      notification_policy: "manager_only",
    },
    periods: [{ id: "period-1", name: "Dinner", starts_at: "18:00", ends_at: "23:00", active: false }],
    templates: [{ id: "auto-1", name: "VIP arrival", status: "inactive" }],
    serviceDay: { status: "recorded", timeZone: "Asia/Riyadh", start: "06:00" },
  }} />);
  expect(screen.getByLabelText("Saved settings")).toHaveTextContent("timezone: Asia/Riyadh");
  expect(screen.getByLabelText("Saved settings")).toHaveTextContent("logo_color: #112233");
  expect(screen.getByText(/Business day starts at 06:00 Asia\/Riyadh/)).toBeInTheDocument();
  expect(screen.getByText(/Dinner · 18:00–23:00 · inactive/)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Set Dinner active" })).toBeInTheDocument();
  expect(screen.getByText(/VIP arrival: inactive/)).toBeInTheDocument();
});

test("an allowed setting save does not expose currency or tax saves", async () => {
  const onAction = jest.fn(async () => ({ ok: true, saved: true }));
  render(<RestaurantSettings state={empty} onAction={onAction} />);
  fireEvent.change(screen.getByLabelText("Timezone"), { target: { value: "Asia/Riyadh" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Save timezone" }));
  });
  expect(onAction).toHaveBeenCalledWith({ action: "saveBranchSetting", key: "timezone", value: "Asia/Riyadh" });
  expect(await screen.findByText("Saved for this branch.")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Period name"), { target: { value: "Dinner" } });
  fireEvent.change(screen.getByLabelText("Period starts"), { target: { value: "18:00" } });
  fireEvent.change(screen.getByLabelText("Period ends"), { target: { value: "23:00" } });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Create inactive service period" }));
  });
  expect(onAction).toHaveBeenCalledWith({
    action: "createServicePeriod",
    name: "Dinner",
    startsAt: "18:00",
    endsAt: "23:00",
    active: false,
  });
  expect(screen.queryByRole("button", { name: /Save currency/i })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: /Save tax/i })).not.toBeInTheDocument();
});

test("staff configuration is mounted for a manager and hidden from a waiter", () => {
  global.fetch = jest.fn(async () => ({
    ok: false,
    json: async () => ({ ok: false, reason: "not_found" }),
    body: null,
  }));
  window.sessionStorage.setItem("nac-staff-session", JSON.stringify({
    token: "manager-token",
    email: "manager.khobar@nac.test",
    role: "manager",
    branchId: "khobar",
  }));
  const manager = render(<StaffApp />);
  expect(screen.getByRole("heading", { name: "Restaurant configuration" })).toBeInTheDocument();
  expect(screen.getByTestId("currency-lock")).toBeInTheDocument();
  manager.unmount();
  window.sessionStorage.setItem("nac-staff-session", JSON.stringify({
    token: "waiter-token",
    email: "waiter.khobar@nac.test",
    role: "waiter",
    branchId: "khobar",
  }));
  render(<StaffApp />);
  expect(screen.queryByRole("heading", { name: "Restaurant configuration" })).not.toBeInTheDocument();
  window.sessionStorage.clear();
});
