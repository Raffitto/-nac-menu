// Deterministic evidence answers for the explicitly enabled loopback rehearsal.
// Never call the live Ask NAC API, external model, storage or operational service.
import { demoEvidenceAllowed, demoEvidenceReport } from "./demoEvidence";
import { sundayWeekStart, weeklyStockReport } from "./weeklyStockReport";

const money = value => value == null ? "Unavailable" : (value / 100).toFixed(2) + " SAR";
const qty = (value, unit) => value == null ? "Unavailable" : value + " " + unit;

export const REHEARSAL_QUESTIONS = Object.freeze([
  { id: "bill", label: "What is the discounted ticket total?", view: "reports" },
  { id: "stock", label: "What has the order and daily entry consumed?", view: "inventory" },
  { id: "recipe", label: "Which recipe was used?", view: "food-bible" },
  { id: "daily", label: "How much waste, transfer and staff food is recorded?", view: "reports" },
  { id: "reviews", label: "How many guest reviews did we receive?", view: "reviews" },
]);

export function rehearsalQuestions(context) {
  if (context?.view !== "intelligence" || !demoEvidenceAllowed(context)) return [];
  return REHEARSAL_QUESTIONS.filter(q => context.canAccessNav(q.view) === true);
}

export function rehearsalAnswer(run, questionId, context) {
  const question = rehearsalQuestions(context).find(q => q.id === questionId);
  // Fail closed before even deriving the report; question ids are not permission tokens.
  if (!question) return null;
  const r = demoEvidenceReport(run);
  let headline, details, columns, rows, caveat, sources;
  if (questionId === "bill") {
    headline = r.status === "cancelled" ? "The fictional ticket is cancelled." : money(r.unpaidMinor) + " outstanding";
    details = [["Gross", money(r.grossMinor)], ["Discount", money(r.discountMinor)], ["Recognized revenue", "Not recognized"]];
    caveat = "An unpaid test bill is not recognized revenue. No payment was captured.";
    sources = [r.orderId, r.itemId];
  } else if (questionId === "stock") {
    const stock = r.reconciliation.rows;
    const unknown = stock.filter(s => s.projected == null).length;
    const negative = stock.filter(s => s.negative).length;
    const stale = stock.filter(s => s.countState === "Stale — recount").length;
    headline = unknown ? "Projection incomplete — " + unknown + " item(s) lack eligible usage." : "Projected balances for " + stock.length + " fictional stock items";
    details = [["Order recipe cost", money(r.theoreticalCostMinor)], ["Negative projections", String(negative)], ["Stale simulated counts", String(stale)]];
    columns = ["Item", "Order use", "Waste", "Transfer", "Staff food", "Projected", "Count status", "Variance"];
    rows = stock.map(s => [s.name, qty(s.salesUse,s.unit), qty(s.waste,s.unit), qty(s.transfer,s.unit), qty(s.staffFood,s.unit), qty(s.projected,s.unit), s.countState, qty(s.variance,s.unit)]);
    caveat = "Projection only. No actual stock or physical count is claimed; finished portions are estimates, not another ingredient deduction.";
    sources = [r.orderId, r.recipeVersionId, ...r.reconciliation.entries.map(e => e.sourceRow)];
  } else if (questionId === "recipe") {
    headline = r.status === "accepted" && r.movementCount > 0 ? "The synthetic recipe version produced theoretical movements." : "Synthetic recipe fixture — no active consumption claimed.";
    details = [["Version",r.recipeVersionId],["Order status",r.status]];
    columns = ["Ingredient", "Per portion", "Unit"];
    rows = run.recipe.lines.map(l => [l.name,l.quantity,l.unit]);
    caveat = "The fictional fixture is not a verified NAC recipe or operational recipe approval. The latest source audit requires current native IDs, recipe versions, and yields to be confirmed.";
    sources = [r.recipeVersionId, r.itemId];
  } else if (questionId === "daily") {
    const start = sundayWeekStart(r.businessDate);
    const reports = ["waste","transfer","staff-meal"].map(type=>weeklyStockReport(run,type,start));
    headline = r.reconciliation.entries.length + " synthetic entries recorded";
    details = [["Waste estimate",money(r.reconciliation.wasteCostMinor)],["Transfer value",money(r.reconciliation.transferCostMinor)],["Staff meal estimate",money(r.reconciliation.staffMealCostMinor)]];
    columns = ["Report","Recorded entries","Days with entries"];
    rows = reports.map((report,i)=>[["Waste","Transfer","Staff meals"][i],String(report.entries.length),report.capturedDates.length+"/7"]);
    caveat = "Recorded rehearsal entries only. Missing days are not zero. Separate totals are not actual expense, revenue or full weekly coverage.";
    sources = ["Week of "+start,...r.reconciliation.entries.map(e=>e.sourceRow)];
  } else {
    headline = "Verified public review count is unavailable.";
    details = [["Synthetic QR redirects",String(r.reviewRedirects)],["Verified public reviews","Unavailable"]];
    caveat = "A QR redirect is not a posted review. No Google review count or conversion rate can be inferred.";
    sources = [r.runId + " · synthetic redirect flag"];
  }
  return {question, headline, details, columns, rows, caveat, sources, source: "Synthetic rehearsal · " + r.businessDate, runId:r.runId};
}

export function rehearsalAnswerPrintJob(answer) {
  if (!answer) throw Error("No allowed evidence answer");
  return {
    title: answer.question.label, context: answer.source + " · " + answer.runId,
    notice: "SYNTHETIC — GUIDED EVIDENCE ANSWER, NOT LIVE AI OR AN OPERATIONAL REPORT",
    landscape: !!answer.columns && answer.columns.length > 5,
    sections: [
      {id:"answer",title:"Answer",paragraphs:[answer.headline],columns:["Measure","Value"],rows:answer.details,notice:answer.caveat},
      ...(answer.columns?[{id:"details",title:"Supporting details",columns:answer.columns,rows:answer.rows,notice:answer.caveat}]:[]),
      {id:"sources",title:"Source references",paragraphs:answer.sources,notice:answer.caveat}
    ]
  };
}
