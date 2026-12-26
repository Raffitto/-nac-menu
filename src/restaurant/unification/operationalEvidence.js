import { serviceActionAllowed } from "../security/servicePermissions";
import { restaurantEvidence, sameTenantAndBranch, SERVICE_LIFECYCLE } from "./contracts";

export const STEP_ACTIONS = Object.freeze({
  reserved: "reserve",
  arrived: "markArrived",
  seated: "seatParty",
  ordered: "addItem",
  kitchen: "setKitchenStatus",
  paid: "recordSimulatedPayment",
  departed: "markLeft",
  cleaning: "setTableHold",
});

export function serviceStepAllowed(role, step) {
  const action = STEP_ACTIONS[step];
  if (!action || !SERVICE_LIFECYCLE.includes(step)) return false;
  return serviceActionAllowed(role, action);
}

export function inventoryEvidence(sale = {}) {
  const recipeKnown = Boolean(sale.recipeId);
  return {
    readOnly: true,
    stockDeducted: false,
    foodicsMovement: false,
    sourceId: sale.orderItemId || null,
    catalogueItemId: sale.catalogueItemId || null,
    occurredAt: sale.occurredAt || null,
    quantity: Number.isInteger(sale.quantity) ? sale.quantity : null,
    recipeId: recipeKnown ? sale.recipeId : null,
    recipeStatus: recipeKnown ? "linked" : "recipe_not_connected",
    quantitiesInvented: false,
  };
}

function sumMinor(rows) {
  if (!rows.length) return 0;
  if (rows.some((row) => !Number.isInteger(row.amountMinor))) return null;
  return rows.reduce((sum, row) => sum + row.amountMinor, 0);
}

export function managementFigures(rows = []) {
  const payments = rows.filter((row) => row.kind === "payment");
  const items = rows.filter((row) => row.kind === "item");
  const simulated = payments.filter((row) => row.testMode === true);
  const actual = payments.filter((row) => row.testMode === false);
  const covers = rows.every((row) => row.covers == null || Number.isInteger(row.covers))
    ? rows.reduce((sum, row) => sum + (Number.isInteger(row.covers) ? row.covers : 0), 0)
    : null;
  return {
    simulatedMinor: sumMinor(simulated),
    collectedMinor: sumMinor(actual),
    itemSalesMinor: sumMinor(items),
    recognizedRevenueMinor: null,
    covers: rows.some((row) => Number.isInteger(row.covers)) ? covers : null,
    labels: {
      simulated: "simulated",
      collected: "actual_collections",
      itemSales: "item_sales",
      recognizedRevenue: "not_calculated",
    },
  };
}

export function readRestaurantEvidence(records = [], actor = {}) {
  const input = records.map((row) => ({ ...row }));
  const evidence = [];
  for (const record of input) {
    const gate = sameTenantAndBranch(actor, record);
    if (!gate.ok) continue;
    evidence.push(restaurantEvidence(record));
  }
  return { ok: true, writable: false, writes: 0, evidence };
}
