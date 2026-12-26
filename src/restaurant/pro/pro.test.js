import { partitionHeld, rankProducts, repeatableItems, seatTarget } from "./posSpeed";
import { mergeGuestProfiles, visibleGuestProfile } from "./guestProfile";
import {
  forecastFromObservations,
  previewAutomation,
  prioritizeTicket,
  revenuePerSeatHour,
  salesSummary,
  suggestPairings,
} from "./commercial";

test("search puts a name match ahead of a later favorite and keeps unavailable products visible", () => {
  const rows = rankProducts([
    { itemId: "olives", name: "Olives", available: true },
    { itemId: "halloumi", name: "Halloumi Fries", available: false },
    { itemId: "honey", name: "Honey Sweet Potato", available: true },
  ], { query: "h", favorites: ["honey"], recentIds: [] });
  expect(rows.map((row) => row.itemId)).toEqual(["honey", "halloumi"]);
  expect(rows[0].favorite).toBe(true);
  expect(rows[1].unavailable).toBe(true);
});

test("a seat outside the party is rejected and a held line is not sent", () => {
  expect(seatTarget(4, 5).reason).toBe("seat_not_in_party");
  expect(seatTarget(4, "table").scope).toBe("table");
  expect(partitionHeld([{ id: "a" }, { id: "b", held: true }])).toEqual({
    send: [{ id: "a" }],
    held: [{ id: "b", held: true }],
  });
  expect(repeatableItems([{ itemId: "olives", name: "Olives", quantity: 1, status: "served" }, { status: "cancelled" }])).toHaveLength(1);
});

test("a waiter sees allergies but not management notes or spend", () => {
  const profile = {
    id: "g1",
    name: "Nora",
    recorded: { allergies: "sesame", managementNotes: "owner guest", complaints: "slow mains" },
    inferred: { favoriteDishes: ["Olives"] },
    spendMinor: 15000,
    visits: [{}],
  };
  const waiter = visibleGuestProfile(profile, "waiter");
  expect(waiter.profile.recorded.allergies).toBe("sesame");
  expect(waiter.profile.recorded.managementNotes).toBeUndefined();
  expect(waiter.profile.spendMinor).toBeNull();
  expect(visibleGuestProfile(profile, "guest").reason).toBe("guest_profile_restricted");
  expect(mergeGuestProfiles({ keeper: profile, duplicate: { id: "g2" }, actorRole: "waiter" }).reason).toBe("merge_not_authorized");
});

test("revenue and forecasts do not invent missing capacity or history", () => {
  expect(salesSummary([{ amountMinor: 1000, covers: 2, simulated: true }]).spendPerGuestMinor).toBe(500);
  expect(salesSummary([{ amountMinor: 1000, simulated: true }]).spendPerGuestStatus).toBe("covers_not_recorded");
  expect(revenuePerSeatHour({ grossMinor: 1000 }).reason).toBe("capacity_not_verified");
  expect(forecastFromObservations([1, 2, 3]).reason).toBe("insufficient_observations");
  expect(forecastFromObservations([10, 10, 10, 10, 10, 10, 10, 30], { synthetic: true }).label).toBe("synthetic_demonstration");
});

test("pairings need recorded evidence and automation cannot refund", () => {
  expect(suggestPairings([{ fromId: "mains", toId: "fries", count: 1, evidence: "recorded_orders" }])).toEqual([]);
  expect(suggestPairings([
    { fromId: "mains", toId: "fries", count: 4, evidence: "recorded_orders" },
    { fromId: "mains", toId: "nuts", count: 3, evidence: "recorded_orders", allergenTags: ["nuts"] },
  ], { allergens: ["nuts"], unavailable: ["fries"] })).toEqual([]);
  expect(previewAutomation({ id: "r", status: "active", action: "refund", when: "variance" }, { event: "variance" }).reason).toBe("financial_action_forbidden");
  expect(previewAutomation({ id: "r", status: "draft", action: "notify", when: "vip_arrival" }, { event: "vip_arrival" }).preview).toBe(true);
  expect(prioritizeTicket({ held: true }).priority).toBe("held");
  expect(prioritizeTicket({ elapsedSeconds: 700, targetSeconds: 600 }).escalate).toBe(true);
  expect(prioritizeTicket({}).reason).toBe("timer_not_recorded");
});
