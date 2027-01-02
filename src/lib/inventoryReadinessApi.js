import { supabase } from "./supabase";
import { filterRowsByRbacProfile } from "./rbacQueryScope";
import {
  clampInventoryTruthBranch,
  fetchInventoryTruthFoundation,
  fetchInventoryTruthSales,
} from "./inventoryTruthApi";
import { runInventoryReadinessAudit } from "../inventory/truth/readinessAudit";
import { isMissingColumnError } from "../inventory/truth/readers";

const MENU_SELECT = "id,name_en,active,branch_id,placement_group_id";
const VERSION_AUDIT_SELECT = "id,recipe_id,version_number,status,yield_percentage,created_at,updated_at,documentation";
const VERSION_AUDIT_SELECT_LEGACY = "id,recipe_id,version_number,status,yield_percentage,created_at";
const COST_HISTORY_SELECT = "id,branch_id,ingredient_id,canonical_unit_cost,weighted_average_cost,canonical_unit,purchase_date,effective_at,costing_method,receipt_id";
const INVOICE_LINE_SELECT = "id,invoice_id,ingredient_id,original_unit,canonical_unit,unit_price,line_total,pack_size,pack_unit,conversion_factor,canonical_received_quantity,original_quantity";
const INVOICE_SELECT = "id,branch_id,status";
const RECEIPT_LINE_SELECT = "id,ingredient_id,receipt_id,canonical_quantity,canonical_unit,unit_cost_canonical,line_total";
const RECEIPT_SELECT = "id,branch_id,effective_at,status";

function requireClient() {
  if (!supabase) throw new Error("Supabase is not configured");
  return supabase;
}

async function unwrap(request, context) {
  const { data, error } = await request;
  if (error) throw new Error(`${context}: ${error.message}`);
  return data;
}

export async function fetchVersionAuditRows(client = requireClient()) {
  const { data, error } = await client
    .from("inventory_recipe_versions")
    .select(VERSION_AUDIT_SELECT);
  if (!error) return data || [];
  if (isMissingColumnError(error)) {
    const legacyRows = await unwrap(
      client.from("inventory_recipe_versions").select(VERSION_AUDIT_SELECT_LEGACY),
      "Fetch recipe version audit fields",
    );
    return (legacyRows || []).map((row) => ({
      ...row,
      updated_at: row.updated_at ?? row.created_at ?? null,
      documentation: row.documentation ?? {},
    }));
  }
  throw new Error(`Fetch recipe version audit fields: ${error.message}`);
}

async function fetchPaged(buildQuery, { pageSize = 1000, maxRows = 20000, context = "Fetch rows" } = {}) {
  const rows = [];
  while (rows.length <= maxRows) {
    const from = rows.length;
    const take = Math.min(pageSize, maxRows - from + 1);
    const { data, error } = await buildQuery().order("id", { ascending: true }).range(from, from + take - 1);
    if (error) throw new Error(`${context}: ${error.message}`);
    if (!data?.length) return rows;
    rows.push(...data);
  }
  throw new Error(`${context}: source exceeds safe scan limit; narrow the scope before interpreting counts`);
}

export const INVENTORY_READINESS_SELECTS = Object.freeze({
  MENU_SELECT,
  VERSION_AUDIT_SELECT,
  COST_HISTORY_SELECT,
  INVOICE_LINE_SELECT,
  RECEIPT_LINE_SELECT,
  RECEIPT_SELECT,
  INVOICE_SELECT,
});

// A purchase line is evidence only if its parent is visible in the requested
// scope. In particular, missing receipt parents must not become network rows.
export function scopeReadinessPurchaseEvidence({ branchId, rbacProfile, invoices, invoiceLines, receipts, receiptLines }) {
  const inBranch = row => !branchId || row.branch_id === branchId;
  const usableInvoiceStates = new Set(["uploaded", "extracted", "needs_review", "ready_to_approve", "approved", "posted"]);
  const invoiceParents = filterRowsByRbacProfile(rbacProfile, invoices || [])
    .filter(row => inBranch(row) && usableInvoiceStates.has(String(row.status || "").toLowerCase()));
  const receiptParents = filterRowsByRbacProfile(rbacProfile, receipts || [])
    .filter(row => inBranch(row) && String(row.status || "").toLowerCase() === "posted");
  const invoiceById = new Map(invoiceParents.map(row => [row.id, row]));
  const receiptById = new Map(receiptParents.map(row => [row.id, row]));
  return {
    invoiceLines: (invoiceLines || []).filter(row => invoiceById.has(row.invoice_id)),
    receiptLines: (receiptLines || []).filter(row => receiptById.has(row.receipt_id)).map(row => ({
      ...row,
      effective_at: receiptById.get(row.receipt_id).effective_at || null,
      branch_id: receiptById.get(row.receipt_id).branch_id || null,
    })),
  };
}

export async function fetchInventoryReadinessAudit({
  branchId = null,
  periodStart,
  periodEnd,
  access = null,
  rbacProfile = null,
} = {}) {
  const clamped = clampInventoryTruthBranch({ requestedBranch: branchId, access, rbacProfile });
  if (!clamped) throw new Error("Select an authorized branch for inventory readiness; purchase evidence is not combined across branches.");
  const client = requireClient();
  const [foundation, sales, menuItems, versions, costHistory, invoiceLines, invoices, receiptLines, receipts] = await Promise.all([
    fetchInventoryTruthFoundation({ branchId: clamped, access, rbacProfile }),
    fetchInventoryTruthSales({ branchId: clamped, periodStart, periodEnd, access, rbacProfile }),
    unwrap(
      clamped
        ? client.from("menu_items").select(MENU_SELECT).eq("branch_id", clamped)
        : client.from("menu_items").select(MENU_SELECT),
      "Fetch menu identities",
    ),
    fetchVersionAuditRows(client),
    unwrap(
      clamped
        ? client.from("inventory_ingredient_cost_history").select(COST_HISTORY_SELECT).eq("branch_id", clamped)
        : client.from("inventory_ingredient_cost_history").select(COST_HISTORY_SELECT),
      "Fetch cost history",
    ),
    fetchPaged(
      () => client.from("inventory_invoice_lines").select(INVOICE_LINE_SELECT),
      { context: "Fetch invoice lines", maxRows: 8000 },
    ),
    unwrap(
      clamped
        ? client.from("inventory_invoices").select(INVOICE_SELECT).eq("branch_id", clamped)
        : client.from("inventory_invoices").select(INVOICE_SELECT),
      "Fetch invoices",
    ),
    fetchPaged(
      () => client.from("inventory_purchase_receipt_lines").select(RECEIPT_LINE_SELECT),
      { context: "Fetch receipt lines", maxRows: 8000 },
    ),
    unwrap(
      clamped
        ? client.from("inventory_purchase_receipts").select(RECEIPT_SELECT).eq("branch_id", clamped)
        : client.from("inventory_purchase_receipts").select(RECEIPT_SELECT),
      "Fetch purchase receipts",
    ),
  ]);

  const scopedEvidence = scopeReadinessPurchaseEvidence({
    branchId: clamped, rbacProfile, invoices, invoiceLines, receipts, receiptLines,
  });

  const scopedHistory = filterRowsByRbacProfile(rbacProfile, costHistory || []).filter(row => row.branch_id === clamped);
  const audit = runInventoryReadinessAudit({
    recipes: foundation.recipes,
    versions: versions || foundation.versions,
    lines: foundation.lines,
    ingredients: foundation.ingredients,
    menuItems: menuItems || [],
    salesRows: sales.rows || [],
    catalogueItems: foundation.catalogueItems,
    costStateByIngredientId: foundation.costStateByIngredientId,
    costHistory: scopedHistory,
    invoiceLines: scopedEvidence.invoiceLines,
    receiptLines: scopedEvidence.receiptLines,
    branchId: clamped,
  });

  return {
    branchId: clamped,
    periodStart: sales.periodStart || periodStart,
    periodEnd: sales.periodEnd || periodEnd,
    salesSource: sales.used,
    salesCoverage: sales.coverage,
    actualCoverageStatus: "UNAVAILABLE",
    varianceStatus: "VARIANCE_NOT_COMPUTABLE",
    ...audit,
  };
}
