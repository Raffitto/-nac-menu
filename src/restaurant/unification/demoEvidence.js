// Local rehearsal only. No database client, storage, or Foodics adapter.
// This is a synthetic story, not a restaurant order or a live inventory count.
import { isRestaurantLoopback } from "../demoMode";
import { canProfileReadBranch } from "../../lib/rbacIntelligenceScope";
import { addDecimal, subtractDecimal } from "../../inventory/inventoryIntelligence";
import { planEligibleKitchenConsumption, resolveConsumptionSource } from "../inventory/consumptionEligibility";
import { applyLocalDiscount } from "../service/staffDiscount";
import { recordStockDemoEntry,recordStockDemoCount,stockReconciliation,sampleStockInputs } from "./stockRehearsal";
import { resolveBusinessDate } from "./businessDate";

export const DEMO_VIEWS = Object.freeze(["overview", "food-bible", "inventory", "reports", "reviews", "intelligence"]);
const SOURCE = "synthetic_approved_fixture";
const BRANCH = "khobar";
const PREFIX = "nac-demo-";
export function demoEvidenceAllowed({ hostname, search, profile, view, canAccessNav } = {}) {
  return isRestaurantLoopback(hostname)
    && new URLSearchParams(search || "").get("demo-evidence") === "1"
    && profile?.assignmentPending !== true
    && canProfileReadBranch(profile, BRANCH)
    && DEMO_VIEWS.includes(view)
    && typeof canAccessNav === "function" && canAccessNav(view) === true;
}

export function createDemoRun(runId = "nac-demo-20261224-001") {
  if (typeof runId !== "string" || !/^nac-demo-[a-z0-9-]{1,64}$/.test(runId)) throw new Error("invalid_demo_run_id");
  const catalogueItemId = runId + ":dish";
  const recipe = {
    catalogueItemId, versionId: runId + ":recipe-v1", approved: true, consumptionSource: SOURCE,
    name: "Synthetic olive and cheese dish",
    lines: [
      { ingredientId: runId + ":olive", name: "Demo olives", quantity: "0.1", unit: "kilogram", yieldPercent: 100, unitCostMinor: 1000 },
      { ingredientId: runId + ":cheese", name: "Demo cheese", quantity: "0.02", unit: "kilogram", yieldPercent: 100, unitCostMinor: 2000 },
    ],
  };
  return {
    runId, source: SOURCE, branchId: BRANCH, synthetic: true, occurredAt: "2026-12-24T18:00:00Z",
    orderId: runId + ":order", item: { id: runId + ":line", catalogueItemId, quantity: 2, unitPriceMinor: 18850 },
    recipe, priorKeys: [], movements: [], status: "ordered", discounted: false,
    opening: recipe.lines.map(row => ({ingredientId: row.ingredientId, name: row.name, unit: row.unit, quantity:"1"})),
    postings: [], stockEntries:[], stockCounts:{}, stockRevision:0, exampleEntries: false, reviewRedirectRecorded: false, lastResult: "not_accepted",
  };
}
function assertRun(run) {
  if (!run || run.synthetic !== true || run.source !== SOURCE || run.branchId !== BRANCH
    || !run.runId?.startsWith(PREFIX) || resolveConsumptionSource(run.recipe) !== SOURCE
    || !run.orderId?.startsWith(run.runId + ":") || !run.item?.id?.startsWith(run.runId + ":")
    || !run.recipe?.versionId?.startsWith(run.runId + ":")
    || run.recipe?.lines?.some(line => !line.ingredientId?.startsWith(run.runId + ":"))) throw new Error("not_a_synthetic_demo_run");
}
export function advanceDemo(run, action) {
  assertRun(run);
  if (action?.type === "stock-entry" || action?.type === "stock-count") {
    try { return action.type === "stock-entry" ? recordStockDemoEntry(run,action.input) : recordStockDemoCount(run,action.input); }
    catch(error) { return {...run,lastResult:"Rejected: "+error.message}; }
  }
  if (action === "example-entries") {
    if(run.exampleEntries)return run;
    try {
      const next=sampleStockInputs(run).reduce((state,input)=>recordStockDemoEntry(state,input),run);
      return {...next,exampleEntries:true,lastResult:"sample_entries_recorded"};
    } catch(error) { return {...run,lastResult:"Rejected: "+error.message}; }
  }
  if (action === "review-redirect") return {...run, reviewRedirectRecorded: true, lastResult: "sample_redirect_recorded"};
  if (action === "discount") return run.status === "cancelled" ? run : {...run, discounted: true};
  if (!["accept", "replay", "cancel"].includes(action)) throw new Error("invalid_demo_action");
  if (run.status === "cancelled" && action !== "cancel") return {...run, lastResult:"order_cancelled"};
  if (action === "replay" && run.status !== "accepted") return {...run, lastResult:"not_accepted"};
  const plan = planEligibleKitchenConsumption({
    source: resolveConsumptionSource(run.recipe), recipe: run.recipe, item: run.item,
    priorKeys: run.priorKeys, triggerStatus: action === "cancel" ? "cancelled" : "accepted",
  });
  const status = action === "cancel" ? "cancelled" : "accepted";
  if (!plan.post) return {...run, status, stockRevision:(run.stockRevision||0)+(status===run.status?0:1), lastResult:plan.reason};
  const movementRows = plan.movements.map(row => ({...row, orderId:run.orderId, itemId:run.item.id,
    versionId:run.recipe.versionId, idempotencyKey:plan.idempotencyKey, kind:plan.kind, source:SOURCE}));
  return {...run, status, stockRevision:(run.stockRevision||0)+1, priorKeys:[...run.priorKeys,plan.idempotencyKey], movements:[...run.movements,...movementRows],
    postings:[...run.postings,{key:plan.idempotencyKey,kind:plan.kind,costMinor:plan.foodCostMinor}], lastResult:plan.reason};
}
export function demoEvidenceReport(run) {
  assertRun(run);
  const grossMinor = run.item.quantity * run.item.unitPriceMinor;
  const bill = {id:run.runId + ":bill",total:grossMinor/100,outstanding:grossMinor/100};
  const [due] = run.discounted ? applyLocalDiscount([bill],{billId:bill.id,basis:"percent",value:10}) : [bill];
  const cancelled = run.status === "cancelled";
  const stock = run.opening.map(row => {
    let consumption = "0";
    for (const movement of run.movements.filter(m => m.ingredientId === row.ingredientId && m.unit === row.unit)) {
      consumption = movement.kind === "consume" ? addDecimal(consumption,movement.quantity) : subtractDecimal(consumption,movement.quantity);
    }
    return {...row, theoreticalConsumption:run.status === "accepted" && !run.postings.length ? null : consumption, theoreticalEnd:run.status === "accepted" && !run.postings.length ? null : subtractDecimal(row.quantity,consumption), measuredCount:null, actualVariance:null};
  });
  const cost = (run.status === "accepted" && !run.postings.length) || run.postings.some(p=>p.costMinor == null) ? null
    : run.postings.reduce((sum,p)=>sum+(p.kind === "consume" ? p.costMinor : -p.costMinor),0);
  const reconciliation=stockReconciliation(run,stock);
  return {
    runId:run.runId, source:SOURCE, synthetic:true, branchId:BRANCH, businessDate:resolveBusinessDate(run.occurredAt,"06:00").date,
    orderId:run.orderId, itemId:run.item.id, recipeVersionId:run.recipe.versionId, status:run.status, lastResult:run.lastResult,
    grossMinor:cancelled?null:grossMinor, discountMinor:cancelled?null:grossMinor-Math.round(due.total*100),
    unpaidMinor:cancelled?null:Math.round(due.outstanding*100), recognizedRevenueMinor:null,
    theoreticalCostMinor:cost, stock, movementCount:run.movements.length,
    reconciliation, wasteEntries:reconciliation.entries.filter(e=>e.type==="waste"), transferEntries:reconciliation.entries.filter(e=>e.type==="transfer"), staffMealEntries:reconciliation.entries.filter(e=>e.type==="staff-meal"), reviewRedirects:run.reviewRedirectRecorded?1:0, verifiedPublicReviews:null,
    actualStockWritten:false, foodicsWritten:false, paymentCaptured:false,
  };
}
