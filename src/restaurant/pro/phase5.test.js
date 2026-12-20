import { channelForNewWaiterLine, revalidateModifiers, stageOpenCheck, stagePreviousVisit } from "./phase5";

const toast = {
  itemId: "toast",
  name: "French Toast",
  unitMinor: 5900,
  available: true,
  modifiers: [{ id: "honey", name: "Extra honey", unitMinor: 400 }],
};
const olives = { itemId: "olives", name: "Olives", unitMinor: 1600, available: true, modifiers: [] };

test("a whole check stages unchanged lines and asks when one price changed", () => {
  const plan = stageOpenCheck({
    lines: [
      { itemId: "toast", name: "French Toast", quantity: 1, unitMinor: 6300, status: "queued", modifiers: [{ id: "honey", name: "Extra honey" }], seat: 2 },
      { itemId: "olives", name: "Olives", quantity: 2, unitMinor: 1600, status: "ready", modifiers: [] },
      { itemId: "toast", name: "French Toast", quantity: 1, unitMinor: 5900, status: "cancelled", modifiers: [] },
      { itemId: "olives", name: "Olives", quantity: 1, unitMinor: 1600, status: "queued", held: true, modifiers: [] },
    ],
    products: [{ ...toast, unitMinor: 6200 }, olives],
  });
  expect(plan.sent).toBe(false);
  expect(plan.financialWrites).toBe(0);
  expect(plan.usesPreviousPrice).toBe(false);
  expect(plan.staged).toEqual([
    expect.objectContaining({ itemId: "olives", unitMinor: 1600, lineMinor: 3200, quantity: 2, sent: false }),
  ]);
  expect(plan.confirmations).toEqual([
    expect.objectContaining({
      itemId: "toast",
      reason: "price_changed",
      previousUnitMinor: 6300,
      currentUnitMinor: 6600,
      staged: false,
      seat: 2,
      usesPreviousPrice: false,
    }),
  ]);
  expect(plan.staged.some((line) => line.unitMinor === 5900 || line.unitMinor === 6300)).toBe(false);
});

test("a modifier that left the product or has no price is dropped", () => {
  const plan = stageOpenCheck({
    lines: [{
      itemId: "toast",
      name: "French Toast",
      quantity: 1,
      unitMinor: 5900,
      status: "queued",
      modifiers: [
        { id: "honey", name: "Extra honey" },
        { id: "gone", name: "Old syrup" },
      ],
    }],
    products: [{
      ...toast,
      modifiers: [
        { id: "honey", name: "Extra honey", unitMinor: null },
        { id: "kept", name: "Berry", unitMinor: 0 },
      ],
    }],
  });
  expect(plan.staged[0].modifiers.map((modifier) => modifier.id)).toEqual([]);
  expect(plan.staged[0].unitMinor).toBe(5900);
  expect(plan.droppedModifiers.map((modifier) => modifier.reason).sort()).toEqual(["no_price", "not_on_product"]);
  expect(revalidateModifiers(toast, [{ id: "honey", name: "Extra honey" }]).kept[0].unitMinor).toBe(400);
});

test("a previous visit repeats only lines tied to a recorded prior order", () => {
  const none = stagePreviousVisit({ guestId: "guest-1", priorOrderIds: [], lines: [], products: [olives] });
  expect(none).toMatchObject({ ok: false, reason: "no_prior_order", sent: false, financialWrites: 0 });
  expect(none.message).toMatch(/No prior order is recorded/);
  const currentOnly = stagePreviousVisit({
    guestId: "guest-1",
    priorOrderIds: ["order-old"],
    lines: [{ itemId: "olives", name: "Olives", quantity: 1, unitMinor: 1600, status: "served", orderId: "order-now", modifiers: [] }],
    products: [olives],
  });
  expect(currentOnly.reason).toBe("no_prior_order");
  const prior = stagePreviousVisit({
    guestId: "guest-1",
    priorOrderIds: ["order-old"],
    lines: [
      { itemId: "olives", name: "Olives", quantity: 1, unitMinor: 1600, status: "served", orderId: "order-old", modifiers: [] },
      { itemId: "toast", name: "French Toast", quantity: 1, unitMinor: 5000, status: "served", orderId: "order-old", modifiers: [] },
    ],
    products: [olives, toast],
  });
  expect(prior.ok).toBe(true);
  expect(prior.staged.map((line) => line.itemId)).toEqual(["olives"]);
  expect(prior.confirmations[0]).toMatchObject({ itemId: "toast", currentUnitMinor: 5900, previousUnitMinor: 5000 });
  expect(prior.sent).toBe(false);
});

test("a new waiter line may be marked waiter_pos and an existing channel stays", () => {
  expect(channelForNewWaiterLine(null)).toEqual({ channelName: "waiter_pos", backfilled: false });
  expect(channelForNewWaiterLine("guest_qr")).toEqual({ channelName: "guest_qr", backfilled: false });
});
