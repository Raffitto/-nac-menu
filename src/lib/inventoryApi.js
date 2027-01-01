import { supabase } from "./supabase";
import { registerSessionBranchCacheReset } from "./branchQueryCache";
import { buildInvoiceLineFingerprint, normalizeText } from "../inventory/inventoryIntelligence";
import { mapIngredientRow, trimIngredientName } from "../inventory/ingredientMaster";
import {
  buildFoodBibleSummary,
  dedupeMenuItems,
  deriveRecipeReadiness,
  findRecipeForMenuIdentity,
  guestMenuStatus,
  isVerificationFixture,
  mapLineRow,
  mapRecipeRow,
  mapStageRow,
  mapVersionRow,
  menuRecipeLinkKind,
  normalizeRecipeType,
  placementLabels,
  READINESS,
  requiresKitchenRecipe,
  computeCanonicalLine,
} from "../inventory/foodBible";
import { fetchMenuCatalogueForBranch } from "./menuApi";
import { mustForkNewDraft, validateRecipeVersionForActivation } from "../inventory/truth/recipeActivation";
import {
  isMissingColumnError,
  isMissingRelationError,
  normalizeLegacyRecipeRow,
} from "../inventory/truth/readers";
import {
  invoiceCaptureError,
  storageObjectAlreadyExists,
} from "../inventory/procurement/captureFailure";

const FOOD_BIBLE_CATEGORY_SELECT = "id,name_en,name_ar,sort_order,branch_id";
const FOOD_BIBLE_SECTION_SELECT = "id,category_id,name_en,name_ar,sort_order,branch_id";
const FOOD_BIBLE_ITEM_SELECT = "id,section_id,name_en,name_ar,sort_order,active,sold_out,hidden_until,placement_group_id,branch_id";
const FOOD_BIBLE_RECIPE_SELECT = "id,name,normalized_name,name_en,name_ar,internal_name,recipe_type,menu_item_id,placement_group_id,branch_id,output_quantity,output_unit,portion_count,portion_size,portion_unit,hero_image_path,active,updated_at,updated_by,created_at";
const FOOD_BIBLE_RECIPE_SELECT_LEGACY = "id,name,normalized_name,recipe_type,menu_item_id,branch_id,output_quantity,output_unit,active,updated_at,created_at";
const FOOD_BIBLE_VERSION_SELECT = "id,recipe_id,version_number,status,updated_at,effective_from,effective_to,approved_by";
const FOOD_BIBLE_VERSION_SELECT_LEGACY = "id,recipe_id,version_number,status,effective_from,effective_to,approved_by,created_at";
const FOOD_BIBLE_INGREDIENT_SELECT = "id,canonical_name,active,base_inventory_unit,category,branch_id,scope";

const foodBibleOverviewCache = new Map();
let staffAccessCache = null;
let inventoryCacheEpoch = 0;

export function clearFoodBibleCaches() {
  inventoryCacheEpoch += 1;
  foodBibleOverviewCache.clear();
  staffAccessCache = null;
}
registerSessionBranchCacheReset(clearFoodBibleCaches);

function requireClient() {
  if (!supabase) throw new Error("Supabase is not configured");
  return supabase;
}

async function unwrap(request, context) {
  const { data, error } = await request;
  if (error) throw new Error(`${context}: ${error.message}`);
  return data;
}

async function currentUserId() {
  const client = requireClient();
  const { data, error } = await client.auth.getUser();
  if (error) throw new Error(`Resolve current user: ${error.message}`);
  if (!data?.user?.id) throw new Error("Authentication required");
  return data.user.id;
}

export async function createIngredient(input) {
  const createdBy = input.createdBy || await currentUserId();
  const row = await unwrap(
    requireClient().from("inventory_ingredients").insert({
      canonical_name: trimIngredientName(input.canonicalName),
      normalized_search_name: normalizeText(input.canonicalName),
      description: input.description || null,
      category: input.category || null,
      base_inventory_unit: input.baseInventoryUnit,
      purchasing_unit: input.purchasingUnit || null,
      yield_percentage: input.yieldPercentage || "100",
      scope: input.branchId ? "branch" : "network",
      branch_id: input.branchId || null,
      allergen_metadata: input.allergenMetadata || {},
      created_by: createdBy,
      active: input.active !== false,
    }).select().single(),
    "Create ingredient"
  );
  return mapIngredientRow(row);
}

export async function assignHumanCode(ingredientId, family) {
  const client = requireClient();
  const allocated = await unwrap(
    client.rpc("allocate_inventory_human_code", { p_family: family }),
    "Allocate human inventory code"
  );
  const code = typeof allocated === "string" ? allocated : null;
  if (!code) throw new Error("Human code allocation did not return a code.");
  const row = await unwrap(
    client.from("inventory_ingredients").update({
      human_code: code,
      inventory_family: family,
    }).eq("id", ingredientId).select().single(),
    "Store human inventory code"
  );
  return mapIngredientRow(row);
}

export async function createSupplier(input) {
  const createdBy = input.createdBy || await currentUserId();
  const supplier = await unwrap(
    requireClient().from("inventory_suppliers").insert({
      supplier_name: input.name,
      normalized_name: normalizeText(input.name),
      legal_name: input.legalName || null,
      vat_number: input.vatNumber || null,
      contact_information: input.contactInformation || {},
      payment_terms: input.paymentTerms || null,
      currency: input.currency || "SAR",
      active: input.active !== false,
      created_by: createdBy,
    }).select().single(),
    "Create supplier"
  );
  if (input.branchIds?.length) {
    await unwrap(
      requireClient().from("inventory_supplier_branches").insert(
        input.branchIds.map((branchId) => ({ supplier_id: supplier.id, branch_id: branchId }))
      ),
      "Assign supplier branches"
    );
  }
  return supplier;
}

export async function createSupplierCatalogueItem(input) {
  return unwrap(
    requireClient().from("inventory_supplier_catalogue_items").insert({
      supplier_id: input.supplierId,
      supplier_sku: input.supplierSku || null,
      original_product_name: input.originalProductName,
      normalized_product_name: normalizeText(input.originalProductName),
      ingredient_id: input.ingredientId,
      purchase_unit: input.purchaseUnit,
      pack_quantity: input.packQuantity || "1",
      pack_size: input.packSize || "1",
      pack_unit: input.packUnit || input.purchaseUnit,
      conversion_factor: input.conversionFactor,
      default_tax_rate: input.defaultTaxRate || "0",
      verification_state: input.verificationState || "unverified",
      created_by: input.createdBy || await currentUserId(),
    }).select().single(),
    "Create supplier catalogue item"
  );
}

export async function verifySupplierAlias(input) {
  return unwrap(
    requireClient().rpc("inventory_verify_supplier_alias", {
      p_supplier_id: input.supplierId,
      p_catalogue_item_id: input.catalogueItemId,
      p_supplier_sku: input.supplierSku || null,
      p_original_description: input.originalDescription,
      p_reason: input.reason || "invoice_review",
    }),
    "Verify supplier alias"
  );
}

export async function hashInvoiceFile(file) {
  const digest = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function invoiceContentType(file) {
  const type = String(file?.type || "").toLowerCase();
  if (type) return type;
  const name = String(file?.name || "").toLowerCase();
  if (name.endsWith(".pdf")) return "application/pdf";
  if (name.endsWith(".png")) return "image/png";
  if (name.endsWith(".webp")) return "image/webp";
  return "image/jpeg";
}

async function invoiceByFileHash(client, fileHash, stage) {
  const { data, error } = await client
    .from("inventory_invoices")
    .select("*")
    .eq("file_hash", fileHash)
    .maybeSingle();
  if (error) throw invoiceCaptureError(stage, error);
  return data;
}

export async function uploadInvoice({
  branchId,
  file,
  supplierId = null,
  invoiceNumber = null,
  invoiceDate = null,
  effectiveReceiptDate = null,
  currency = "SAR",
  notes = null,
  idempotencyKey,
  onStage,
}) {
  const client = requireClient();
  let uploaderId;
  try {
    uploaderId = await currentUserId();
  } catch (error) {
    throw invoiceCaptureError("auth", error);
  }
  let fileHash;
  try {
    fileHash = await hashInvoiceFile(file);
  } catch (error) {
    throw invoiceCaptureError("prepare", error);
  }
  const objectPath = `${branchId}/${fileHash}/${file.name.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
  const existing = await invoiceByFileHash(client, fileHash, "upload");
  if (existing) return { invoice: existing, duplicate: true };

  onStage?.("uploading");
  const uploaded = await client.storage.from("inventory-invoices").upload(objectPath, file, {
    contentType: invoiceContentType(file),
    upsert: false,
  });
  if (uploaded.error && !storageObjectAlreadyExists(uploaded.error)) {
    throw invoiceCaptureError("upload", uploaded.error);
  }

  onStage?.("registering");
  const contentType = invoiceContentType(file);
  const { data: invoice, error: insertError } = await client.from("inventory_invoices").insert({
    branch_id: branchId,
    supplier_id: supplierId,
    source_filename: file.name,
    storage_bucket: "inventory-invoices",
    storage_path: objectPath,
    mime_type: contentType,
    file_size_bytes: file.size,
    file_hash: fileHash,
    status: "uploaded",
    ocr_status: "pending",
    processing_status: "uploaded",
    approval_status: "pending",
    uploader_id: uploaderId,
    invoice_number: invoiceNumber,
    invoice_date: invoiceDate,
    effective_receipt_date: effectiveReceiptDate || invoiceDate,
    currency,
    notes,
    idempotency_key: idempotencyKey || `upload:${branchId}:${fileHash}`,
  }).select().single();
  if (!insertError) return { invoice, duplicate: false };

  const raced = await invoiceByFileHash(client, fileHash, "register");
  if (raced) return { invoice: raced, duplicate: true };
  if (!storageObjectAlreadyExists(uploaded.error)) {
    await client.storage.from("inventory-invoices").remove([objectPath]);
  }
  throw invoiceCaptureError("register", insertError);
}

export async function triggerInvoiceOcr(invoiceId, idempotencyKey = `ocr:${invoiceId}`) {
  return unwrap(
    requireClient().functions.invoke("inventory-invoice-ocr", {
      body: { invoiceId, idempotencyKey },
    }),
    "Trigger invoice OCR"
  );
}

export async function retrieveOcrResult(invoiceId) {
  return unwrap(
    requireClient()
      .from("inventory_invoices")
      .select("*, inventory_invoice_lines(*), inventory_invoice_exceptions(*)")
      .eq("id", invoiceId)
      .single(),
    "Retrieve OCR result"
  );
}

export async function getInvoiceSourceUrl(invoice, expiresIn = 300) {
  const { signedUrl } = await unwrap(
    requireClient().storage
      .from(invoice.storage_bucket || "inventory-invoices")
      .createSignedUrl(invoice.storage_path, expiresIn),
    "Create protected invoice link"
  );
  return signedUrl;
}

export async function normalizeInvoiceHeader(invoiceId, corrections) {
  return updateInvoiceReview(invoiceId, corrections);
}

export async function normalizeInvoiceLines(invoiceId, lines) {
  const client = requireClient();
  const results = [];
  for (const line of lines) {
    results.push(await unwrap(
      client.rpc("inventory_update_invoice_line", {
        p_invoice_id: invoiceId,
        p_line_id: line.id,
        p_patch: line,
        p_reason: line.reason || "review_correction",
      }),
      "Normalize invoice line"
    ));
  }
  return results;
}

export async function confirmLinePack(invoiceId, lineId, packStatus = "verified") {
  return unwrap(
    requireClient().rpc("inventory_update_invoice_line", {
      p_invoice_id: invoiceId,
      p_line_id: lineId,
      p_patch: { packStatus },
      p_reason: "pack_conversion_confirmed",
    }),
    "Confirm pack conversion"
  );
}

export async function updateReceivedQuantity(invoiceId, lineId, receivedQuantity) {
  return unwrap(
    requireClient().rpc("inventory_update_invoice_line", {
      p_invoice_id: invoiceId,
      p_line_id: lineId,
      p_patch: { receivedQuantity },
      p_reason: "received_quantity_confirmed",
    }),
    "Update received quantity"
  );
}

export async function generateMatchCandidates(invoiceLineId) {
  return unwrap(
    requireClient().rpc("inventory_generate_match_candidates", { p_invoice_line_id: invoiceLineId }),
    "Generate ingredient match candidates"
  );
}

export async function confirmLineMapping(input) {
  return unwrap(
    requireClient().rpc("inventory_confirm_line_mapping", {
      p_invoice_line_id: input.invoiceLineId,
      p_ingredient_id: input.ingredientId,
      p_catalogue_item_id: input.catalogueItemId || null,
      p_conversion_factor: input.conversionFactor,
      p_canonical_quantity: input.canonicalQuantity,
      p_canonical_unit: input.canonicalUnit,
      p_create_verified_alias: input.createVerifiedAlias !== false,
      p_reason: input.reason || "manual_review",
    }),
    "Confirm invoice line mapping"
  );
}

export async function updateInvoiceReview(invoiceId, patch) {
  return unwrap(
    requireClient().rpc("inventory_update_invoice_review", {
      p_invoice_id: invoiceId,
      p_patch: patch,
      p_reason: patch.reason || "review_correction",
    }),
    "Update invoice review"
  );
}

export async function approveInvoice(invoiceId, idempotencyKey = `approve:${invoiceId}`) {
  return unwrap(
    requireClient().rpc("inventory_approve_and_post_invoice", {
      p_invoice_id: invoiceId,
      p_idempotency_key: idempotencyKey,
    }),
    "Approve and post invoice"
  );
}

export const postReceipt = approveInvoice;

export async function rejectInvoice(invoiceId, reason) {
  return unwrap(
    requireClient().rpc("inventory_reject_invoice", {
      p_invoice_id: invoiceId,
      p_reason: reason,
    }),
    "Reject invoice"
  );
}

export async function acknowledgePriceVariance(alertId, reason) {
  return unwrap(
    requireClient().rpc("inventory_acknowledge_price_variance", {
      p_alert_id: alertId,
      p_reason: reason,
    }),
    "Acknowledge price variance"
  );
}

export async function resolveInvoiceException(exceptionId, reason) {
  return unwrap(
    requireClient().rpc("inventory_resolve_invoice_exception", {
      p_exception_id: exceptionId,
      p_reason: reason,
    }),
    "Resolve invoice exception"
  );
}

export async function fetchInvoiceHistory({ branchId, from, to, status }) {
  let query = requireClient().from("inventory_invoices").select("*, inventory_suppliers(supplier_name)");
  if (branchId) query = query.eq("branch_id", branchId);
  if (from) query = query.gte("invoice_date", from);
  if (to) query = query.lte("invoice_date", to);
  if (status) query = query.eq("status", status);
  return unwrap(query.order("invoice_date", { ascending: false }), "Fetch invoice history");
}

export async function fetchInventoryReferenceData(branchId) {
  const client = requireClient();
  const [ingredients, suppliers, locations] = await Promise.all([
    unwrap(
      client
        .from("inventory_ingredients")
        .select("*")
        .eq("active", true)
        .or(`branch_id.is.null,branch_id.eq.${branchId}`)
        .order("canonical_name"),
      "Fetch ingredients"
    ),
    unwrap(
      client
        .from("inventory_suppliers")
        .select("*, inventory_supplier_branches!inner(branch_id, active)")
        .eq("active", true)
        .eq("inventory_supplier_branches.branch_id", branchId)
        .eq("inventory_supplier_branches.active", true)
        .order("supplier_name"),
      "Fetch suppliers"
    ),
    unwrap(
      client
        .from("inventory_storage_locations")
        .select("*")
        .eq("branch_id", branchId)
        .eq("active", true)
        .order("name"),
      "Fetch storage locations"
    ),
  ]);
  return { ingredients, suppliers, locations };
}

export async function supplierCandidatesForInvoice(invoiceId) {
  return unwrap(
    requireClient().rpc("inventory_supplier_candidates", { p_invoice_id: invoiceId }),
    "Find supplier candidates"
  );
}

export async function attachSupplierToInvoice({
  invoiceId,
  supplierId = null,
  createName = null,
  confirmSeparate = false,
}) {
  return unwrap(
    requireClient().rpc("inventory_attach_supplier_to_invoice", {
      p_invoice_id: invoiceId,
      p_supplier_id: supplierId,
      p_create_name: createName,
      p_confirm_separate: confirmSeparate,
    }),
    "Attach supplier to invoice"
  );
}

export async function reconcileInvoiceExceptions(invoiceId) {
  return unwrap(
    requireClient().rpc("inventory_reconcile_invoice_exceptions", { p_invoice_id: invoiceId }),
    "Reconcile invoice exceptions"
  );
}

export async function confirmDocumentReceivingTreatment({ invoiceId, treatment }) {
  return unwrap(
    requireClient().rpc("inventory_confirm_document_treatment", {
      p_invoice_id: invoiceId,
      p_treatment: treatment,
      p_reason: "confirmed_for_this_document",
    }),
    "Confirm how this document is received"
  );
}

export async function confirmSupplierReceivingProfile({
  supplierId,
  settlementMode,
  priceRequiredOnReceiving,
  reason = "manager_confirmed_receiving_profile",
}) {
  return unwrap(
    requireClient().rpc("inventory_confirm_supplier_profile", {
      p_supplier_id: supplierId,
      p_settlement_mode: settlementMode,
      p_price_required: priceRequiredOnReceiving,
      p_reason: reason,
    }),
    "Confirm supplier receiving profile"
  );
}

export async function fetchReceiptHistory({ branchId, supplierId, from, to }) {
  let query = requireClient().from("inventory_purchase_receipts").select("*, inventory_purchase_receipt_lines(*)");
  if (branchId) query = query.eq("branch_id", branchId);
  if (supplierId) query = query.eq("supplier_id", supplierId);
  if (from) query = query.gte("effective_at", from);
  if (to) query = query.lte("effective_at", to);
  return unwrap(query.order("effective_at", { ascending: false }), "Fetch receipt history");
}

export async function fetchInventoryBalance({ branchId, locationId, ingredientId }) {
  let query = requireClient().from("inventory_current_stock").select("*").eq("branch_id", branchId);
  if (locationId) query = query.eq("storage_location_id", locationId);
  if (ingredientId) query = query.eq("ingredient_id", ingredientId);
  return unwrap(query, "Fetch inventory balance");
}

export async function fetchStockAsOf({ branchId, asOf, locationId = null, ingredientId = null }) {
  return unwrap(
    requireClient().rpc("inventory_stock_as_of", {
      p_branch_id: branchId,
      p_as_of: asOf,
      p_storage_location_id: locationId,
      p_ingredient_id: ingredientId,
    }),
    "Fetch historical stock"
  );
}

export async function fetchCostHistory({ branchId, ingredientId, from = null, to = null }) {
  let query = requireClient()
    .from("inventory_ingredient_cost_history")
    .select("*")
    .eq("branch_id", branchId)
    .eq("ingredient_id", ingredientId);
  if (from) query = query.gte("effective_at", from);
  if (to) query = query.lte("effective_at", to);
  return unwrap(query.order("effective_at", { ascending: false }), "Fetch cost history");
}

export async function fetchSupplierPriceHistory({ supplierId, ingredientId = null, branchId = null }) {
  let query = requireClient()
    .from("inventory_ingredient_cost_history")
    .select("*")
    .eq("supplier_id", supplierId);
  if (ingredientId) query = query.eq("ingredient_id", ingredientId);
  if (branchId) query = query.eq("branch_id", branchId);
  return unwrap(query.order("effective_at", { ascending: false }), "Fetch supplier price history");
}

export async function fetchRecipeCost({ recipeId, asOf = null }) {
  return unwrap(
    requireClient().rpc("inventory_recipe_cost_as_of", { p_recipe_id: recipeId, p_as_of: asOf }),
    "Fetch recipe cost"
  );
}

export async function fetchMenuItemMargin({ menuItemId, branchId, asOf = null }) {
  return unwrap(
    requireClient().rpc("inventory_menu_margin_as_of", {
      p_menu_item_id: menuItemId,
      p_branch_id: branchId,
      p_as_of: asOf,
    }),
    "Fetch menu item margin"
  );
}

async function createMovement(action, payload) {
  return unwrap(
    requireClient().rpc("inventory_create_operational_movement", {
      p_action: action,
      p_payload: payload,
      p_idempotency_key: payload.idempotencyKey,
    }),
    `Create ${action} movement`
  );
}

export const createWastage = (payload) => createMovement("wastage", payload);
export const createManualAdjustment = (payload) => createMovement("manual_adjustment", payload);
export const createReturnToSupplier = (payload) => createMovement("return_to_supplier", payload);
export const createStaffMeal = (payload) => createMovement("staff_meal", payload);
export const createComplimentaryUsage = (payload) => createMovement("complimentary", payload);
export const createProductionMovement = (payload) => createMovement("production", payload);

export async function createTransfer(payload) {
  return unwrap(
    requireClient().rpc("inventory_create_transfer", {
      p_payload: payload,
      p_idempotency_key: payload.idempotencyKey,
    }),
    "Create inventory transfer"
  );
}

export async function reverseOrCorrectMovement({ movementId, quantity, reason, idempotencyKey }) {
  return unwrap(
    requireClient().rpc("inventory_reverse_movement", {
      p_movement_id: movementId,
      p_corrected_quantity: quantity ?? null,
      p_reason: reason,
      p_idempotency_key: idempotencyKey,
    }),
    "Reverse or correct movement"
  );
}

export async function createStockCount(payload) {
  const count = await unwrap(
    requireClient().from("inventory_stock_counts").insert({
      branch_id: payload.branchId,
      storage_location_id: payload.locationId,
      effective_at: payload.effectiveAt,
      status: "draft",
      created_by: payload.createdBy || await currentUserId(),
      idempotency_key: payload.idempotencyKey,
    }).select().single(),
    "Create stock count"
  );
  if (payload.lines?.length) {
    await unwrap(
      requireClient().from("inventory_stock_count_lines").insert(
        payload.lines.map((line) => ({
          stock_count_id: count.id,
          ingredient_id: line.ingredientId,
          expected_quantity: line.expectedQuantity,
          counted_quantity: line.countedQuantity,
          canonical_unit: line.canonicalUnit,
          notes: line.notes || null,
        }))
      ),
      "Create stock count lines"
    );
  }
  return count;
}

export async function approveStockCount(countId, idempotencyKey = `stock-count:${countId}`) {
  return unwrap(
    requireClient().rpc("inventory_approve_stock_count", {
      p_count_id: countId,
      p_idempotency_key: idempotencyKey,
    }),
    "Approve stock count"
  );
}

export async function fetchIngredients({ branchId, includeInactive = true } = {}) {
  let query = requireClient()
    .from("inventory_ingredients")
    .select("*")
    .or(`branch_id.is.null,branch_id.eq.${branchId}`)
    .order("canonical_name");
  if (!includeInactive) query = query.eq("active", true);
  const rows = await unwrap(query, "Fetch ingredients");
  return rows.map(mapIngredientRow);
}

export async function fetchIngredientById(ingredientId) {
  const row = await unwrap(
    requireClient().from("inventory_ingredients").select("*").eq("id", ingredientId).maybeSingle(),
    "Fetch ingredient",
  );
  return mapIngredientRow(row);
}

export async function findDuplicateIngredient({
  canonicalName,
  branchId = null,
  scope = "branch",
  excludeId = null,
}) {
  const normalized = normalizeText(trimIngredientName(canonicalName));
  if (!normalized) return null;
  let query = requireClient()
    .from("inventory_ingredients")
    .select("id, canonical_name, active, scope, branch_id")
    .eq("normalized_search_name", normalized);
  if (scope === "network") {
    query = query.eq("scope", "network").is("branch_id", null);
  } else {
    query = query.eq("scope", "branch").eq("branch_id", branchId);
  }
  if (excludeId) query = query.neq("id", excludeId);
  return unwrap(query.maybeSingle(), "Check duplicate ingredient name");
}

export async function fetchIngredientDependencySummary(ingredientId) {
  const client = requireClient();
  const [movements, catalogue, receipts] = await Promise.all([
    client
      .from("inventory_movements")
      .select("id", { count: "exact", head: true })
      .eq("ingredient_id", ingredientId)
      .eq("status", "posted"),
    client
      .from("inventory_supplier_catalogue_items")
      .select("id", { count: "exact", head: true })
      .eq("ingredient_id", ingredientId),
    client
      .from("inventory_purchase_receipt_lines")
      .select("id", { count: "exact", head: true })
      .eq("ingredient_id", ingredientId),
  ]);
  if (movements.error) throw new Error(`Check ingredient movements: ${movements.error.message}`);
  if (catalogue.error) throw new Error(`Check supplier catalogue links: ${catalogue.error.message}`);
  if (receipts.error) throw new Error(`Check purchase receipts: ${receipts.error.message}`);
  const movementCount = movements.count || 0;
  const catalogueCount = catalogue.count || 0;
  const receiptCount = receipts.count || 0;
  return {
    movementCount,
    catalogueCount,
    receiptCount,
    hasDependencies: movementCount + catalogueCount + receiptCount > 0,
  };
}

export async function updateIngredient(ingredientId, input) {
  const patch = {
    updated_at: new Date().toISOString(),
  };
  if (input.canonicalName != null) {
    patch.canonical_name = trimIngredientName(input.canonicalName);
    patch.normalized_search_name = normalizeText(patch.canonical_name);
  }
  if (input.category !== undefined) patch.category = input.category || null;
  if (input.baseInventoryUnit != null) patch.base_inventory_unit = input.baseInventoryUnit;
  if (input.description !== undefined) patch.description = input.description || null;
  if (input.active != null) patch.active = Boolean(input.active);
  const row = await unwrap(
    requireClient().from("inventory_ingredients").update(patch).eq("id", ingredientId).select().single(),
    "Update ingredient",
  );
  return mapIngredientRow(row);
}

export async function setIngredientActive(ingredientId, active) {
  return updateIngredient(ingredientId, { active });
}

export async function fetchRecipes({ branchId, includeInactive = false } = {}) {
  let query = requireClient()
    .from("inventory_recipes")
    .select("*")
    .or(`branch_id.is.null,branch_id.eq.${branchId}`)
    .order("name");
  if (!includeInactive) query = query.eq("active", true);
  const rows = await unwrap(query, "Fetch recipes");
  return rows.map(mapRecipeRow);
}

async function fetchRecipeVersions(recipeIds) {
  if (!recipeIds.length) return [];
  return unwrap(
    requireClient()
      .from("inventory_recipe_versions")
      .select("*")
      .in("recipe_id", recipeIds)
      .order("version_number", { ascending: false }),
    "Fetch recipe versions",
  );
}

async function fetchRecipeLines(versionIds) {
  if (!versionIds.length) return [];
  const { data, error } = await requireClient()
    .from("inventory_recipe_version_lines")
    .select("*")
    .in("recipe_version_id", versionIds)
    .order("sort_order");
  if (!error) return data;
  if (isMissingColumnError(error)) {
    return unwrap(
      requireClient()
        .from("inventory_recipe_version_lines")
        .select("*")
        .in("recipe_version_id", versionIds)
        .order("id"),
      "Fetch recipe lines",
    );
  }
  throw new Error(`Fetch recipe lines: ${error.message}`);
}

async function fetchRecipeStages(versionIds) {
  if (!versionIds.length) return [];
  const { data, error } = await requireClient()
    .from("inventory_recipe_stages")
    .select("*")
    .in("recipe_version_id", versionIds)
    .order("sort_order");
  if (!error) return data;
  if (isMissingRelationError(error) || isMissingColumnError(error)) return [];
  throw new Error(`Fetch recipe stages: ${error.message}`);
}

export function pickWorkingVersion(versions, recipeId) {
  const recipeVersions = (versions || []).filter((version) => version.recipe_id === recipeId);
  return recipeVersions.find((version) => version.status === "draft")
    || recipeVersions.find((version) => version.status === "active")
    || recipeVersions[0]
    || null;
}

export async function fetchRecipeBundle(recipeId) {
  const [row, versions] = await Promise.all([
    unwrap(
      requireClient().from("inventory_recipes").select("*").eq("id", recipeId).maybeSingle(),
      "Fetch recipe",
    ),
    fetchRecipeVersions([recipeId]),
  ]);
  if (!row) return null;
  const recipe = mapRecipeRow(row);
  const mappedVersions = (versions || []).map(mapVersionRow);
  const versionRow = pickWorkingVersion(versions, recipeId);
  const version = mapVersionRow(versionRow);
  const versionIds = (versions || []).map((row) => row.id).filter(Boolean);
  const [lineRows, stageRows] = versionIds.length
    ? await Promise.all([fetchRecipeLines(versionIds), fetchRecipeStages(versionIds)])
    : [[], []];
  const allLines = lineRows.map(mapLineRow);
  return {
    recipe,
    version,
    versions: mappedVersions,
    lines: allLines.filter((line) => line.recipeVersionId === version?.id),
    allLines,
    stages: stageRows.map(mapStageRow).filter((stage) => stage.recipeVersionId === version?.id),
  };
}

export async function fetchRecipeUsageCounts(recipeIds = []) {
  if (!recipeIds.length) return {};
  const lines = await unwrap(
    requireClient()
      .from("inventory_recipe_version_lines")
      .select("sub_recipe_id, recipe_version_id")
      .in("sub_recipe_id", recipeIds),
    "Fetch recipe usage",
  );
  const counts = Object.fromEntries(recipeIds.map((id) => [id, 0]));
  for (const line of lines || []) {
    if (line.sub_recipe_id) counts[line.sub_recipe_id] = (counts[line.sub_recipe_id] || 0) + 1;
  }
  return counts;
}

export async function fetchFoodBibleOverview({ branchId, forceRefresh = false } = {}) {
  const capturedEpoch = inventoryCacheEpoch;
  const cacheKey = branchId || "none";
  if (!forceRefresh) {
    const cached = foodBibleOverviewCache.get(cacheKey);
    if (cached) return { ...cached, meta: { ...cached.meta, cacheHit: true } };
  }

  const timings = {};
  const mark = async (label, fn) => {
    const started = typeof performance !== "undefined" ? performance.now() : Date.now();
    const value = await fn();
    timings[label] = Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - started);
    return value;
  };

  const waveStarted = typeof performance !== "undefined" ? performance.now() : Date.now();
  const [
    { data: menuData, error: menuError },
    recipeRows,
    ingredientRows,
    versionRows,
  ] = await Promise.all([
    mark("menuCatalogue", () => fetchMenuCatalogueForBranch({
      branchId,
      categorySelect: FOOD_BIBLE_CATEGORY_SELECT,
      sectionSelect: FOOD_BIBLE_SECTION_SELECT,
      itemSelect: FOOD_BIBLE_ITEM_SELECT,
    })),
    mark("recipes", async () => {
      const { data, error } = await requireClient()
        .from("inventory_recipes")
        .select(FOOD_BIBLE_RECIPE_SELECT)
        .or(`branch_id.is.null,branch_id.eq.${branchId}`)
        .order("name");
      if (!error) return (data || []).map(mapRecipeRow);
      if (isMissingColumnError(error)) {
        const legacyRows = await unwrap(
          requireClient()
            .from("inventory_recipes")
            .select(FOOD_BIBLE_RECIPE_SELECT_LEGACY)
            .or(`branch_id.is.null,branch_id.eq.${branchId}`)
            .order("name"),
          "Fetch recipes",
        );
        return (legacyRows || []).map((row) => mapRecipeRow(normalizeLegacyRecipeRow(row)));
      }
      throw new Error(`Fetch recipes: ${error.message}`);
    }),
    mark("ingredients", async () => {
      const rows = await unwrap(
        requireClient()
          .from("inventory_ingredients")
          .select(FOOD_BIBLE_INGREDIENT_SELECT)
          .or(`branch_id.is.null,branch_id.eq.${branchId}`)
          .order("canonical_name"),
        "Fetch ingredients",
      );
      return rows.map(mapIngredientRow);
    }),
    mark("versions", async () => {
      const { data, error } = await requireClient()
        .from("inventory_recipe_versions")
        .select(FOOD_BIBLE_VERSION_SELECT)
        .order("version_number", { ascending: false });
      if (!error) return data;
      if (isMissingColumnError(error)) {
        const legacyRows = await unwrap(
          requireClient()
            .from("inventory_recipe_versions")
            .select(FOOD_BIBLE_VERSION_SELECT_LEGACY)
            .order("version_number", { ascending: false }),
          "Fetch recipe versions",
        );
        return (legacyRows || []).map((row) => ({
          ...row,
          updated_at: row.updated_at ?? row.created_at ?? null,
        }));
      }
      throw new Error(`Fetch recipe versions: ${error.message}`);
    }),
  ]);
  timings.parallelWall = Math.round((typeof performance !== "undefined" ? performance.now() : Date.now()) - waveStarted);
  if (menuError) throw new Error(`Fetch menu for Food Bible: ${menuError.message}`);

  const recipes = recipeRows.map((recipe) => ({
    ...recipe,
    recipeType: normalizeRecipeType(recipe.recipeType),
  }));
  const recipeIds = new Set(recipes.map((recipe) => recipe.id));
  const versions = (versionRows || []).filter((row) => recipeIds.has(row.recipe_id));
  const versionByRecipe = new Map();
  for (const recipe of recipes) {
    versionByRecipe.set(recipe.id, mapVersionRow(pickWorkingVersion(versions, recipe.id)));
  }

  // Only visible working versions need counts; never scan historical lines for every branch.
  const workingIds = [...new Set([...versionByRecipe.values()].map((v) => v?.id).filter(Boolean))];
  const lineCountRows = await mark("lineCounts", async () => {
    const all = [];
    for (let i = 0; i < workingIds.length; i += 20) {
      const ids = workingIds.slice(i, i + 20);
      const read = () => requireClient().from("inventory_recipe_version_lines")
        .select("recipe_version_id").in("recipe_version_id", ids).order("recipe_version_id");
      let rows;
      try { rows = await unwrap(read(), "Fetch recipe line counts"); }
      catch { rows = await unwrap(read(), "Fetch recipe line counts (retry)"); }
      if ((rows || []).length >= 1000) throw new Error("Recipe line counts exceeded the safe read limit. Retry after narrowing the catalogue.");
      all.push(...(rows || []));
    }
    return all;
  });

  const ingredientById = new Map(ingredientRows.map((ingredient) => [ingredient.id, ingredient]));
  const recipeById = new Map(recipes.map((recipe) => [recipe.id, recipe]));
  const sectionById = Object.fromEntries((menuData?.sections || []).map((section) => [section.id, section]));
  const categoryById = Object.fromEntries((menuData?.categories || []).map((category) => [category.id, category]));
  const menuItemById = Object.fromEntries((menuData?.items || []).map((item) => [item.id, item]));

  const lineCountByVersion = new Map();
  for (const row of lineCountRows || []) {
    const key = row.recipe_version_id;
    lineCountByVersion.set(key, (lineCountByVersion.get(key) || 0) + 1);
  }

  const identities = dedupeMenuItems(menuData?.items || []).filter((identity) => (
    !isVerificationFixture(identity.primaryItem?.name_en, identity.primaryItem?.name_ar)
  ));
  const menuLinkedRecipeIds = new Set();
  const rows = identities.map((identity) => {
    const recipe = findRecipeForMenuIdentity(recipes, identity);
    if (recipe) menuLinkedRecipeIds.add(recipe.id);
    const version = recipe ? versionByRecipe.get(recipe.id) : null;
    const lineCount = version?.id ? (lineCountByVersion.get(version.id) || 0) : 0;
    const linkKind = recipe ? menuRecipeLinkKind(recipe, identity) : null;
    const readinessResult = recipe
      ? deriveRecipeReadiness({
        recipe,
        version,
        lines: [],
        lineCount,
        catalogueMode: true,
        ingredientById,
        recipeById,
        menuItem: menuItemById[recipe?.menuItemId || identity.primaryItem.id],
        cycleDetected: false,
      })
      : { readiness: READINESS.MISSING, checklist: [], issues: [] };
    const section = sectionById[identity.primaryItem.section_id];
    const category = categoryById[section?.category_id];
    const displayName = identity.primaryItem.name_en;
    const categoryName = category?.name_en || "Uncategorised";
    const kitchen = requiresKitchenRecipe({ name: displayName, categoryName });
    const fixture = isVerificationFixture(displayName, recipe?.name, recipe?.internalName);
    const labels = placementLabels(identity.placements, sectionById);
    return {
      kind: "menu_item",
      identityKey: identity.identityKey,
      displayName,
      displayNameAr: identity.primaryItem.name_ar,
      recipeName: recipe?.name || null,
      internalName: recipe?.internalName || null,
      recipeType: recipe?.recipeType || "menu_item",
      recipeId: recipe?.id || null,
      menuItemId: identity.primaryItem.id,
      linkedMenuItemId: recipe?.menuItemId || null,
      linkKind,
      heroImagePath: recipe?.heroImagePath || null,
      placementGroupId: identity.placementGroupId,
      placements: identity.placements,
      placementSummary: labels.join(" · "),
      categoryName,
      guestStatus: guestMenuStatus(identity.primaryItem),
      readiness: readinessResult.readiness,
      lineCount,
      yieldSummary: recipe ? `${recipe.outputQuantity || "—"} ${recipe.outputUnit || ""}` : "—",
      scope: recipe?.scope || "branch",
      updatedAt: recipe?.updatedAt || version?.updatedAt || null,
      requiresKitchenRecipe: kitchen,
      isVerificationFixture: fixture,
      costTrustStatus: null,
      costCompletenessPct: null,
      cost: null,
    };
  });

  for (const recipe of recipes) {
    if (menuLinkedRecipeIds.has(recipe.id)) continue;
    if (isVerificationFixture(recipe.name, recipe.internalName, recipe.nameEn)) continue;
    const version = versionByRecipe.get(recipe.id);
    const lineCount = version?.id ? (lineCountByVersion.get(version.id) || 0) : 0;
    const readinessResult = deriveRecipeReadiness({
      recipe,
      version,
      lines: [],
      lineCount,
      catalogueMode: true,
      ingredientById,
      recipeById,
      menuItem: recipe.menuItemId ? menuItemById[recipe.menuItemId] : null,
      cycleDetected: false,
    });
    const archived = !recipe.active;
    const isComponent = recipe.recipeType !== "menu_item" && recipe.recipeType !== "direct_stock";
    if (!archived && !isComponent) continue;
    rows.push({
      kind: archived ? "archived" : "component",
      identityKey: recipe.id,
      displayName: recipe.name,
      displayNameAr: recipe.nameAr,
      recipeName: recipe.name,
      internalName: recipe.internalName,
      recipeType: recipe.recipeType,
      recipeId: recipe.id,
      menuItemId: recipe.menuItemId,
      placementGroupId: recipe.placementGroupId,
      placements: [],
      placementSummary: "",
      categoryName: archived ? "Archived recipes" : "Kitchen components",
      guestStatus: archived ? "hidden" : null,
      readiness: readinessResult.readiness,
      lineCount,
      linkedMenuItemId: recipe.menuItemId || null,
      linkKind: recipe.menuItemId ? "menu_item" : "unlinked",
      heroImagePath: recipe.heroImagePath || null,
      yieldSummary: `${recipe.outputQuantity || "—"} ${recipe.outputUnit || ""}`,
      scope: recipe.scope,
      updatedAt: recipe.updatedAt,
      requiresKitchenRecipe: false,
      isVerificationFixture: false,
      operationallyActive: !archived,
      costTrustStatus: null,
      costCompletenessPct: null,
      cost: null,
    });
  }

  const overview = {
    summary: buildFoodBibleSummary(rows),
    rows,
    ingredients: ingredientRows,
    recipes,
    hasActiveIngredients: ingredientRows.some((ingredient) => ingredient.active),
    lineGraph: {},
    detailsDeferred: true,
    meta: {
      timings,
      requestCount: 6 + Math.ceil(workingIds.length / 20),
      fetchedAt: new Date().toISOString(),
      cacheHit: false,
    },
  };
  if (capturedEpoch === inventoryCacheEpoch) foodBibleOverviewCache.set(cacheKey, overview);
  return overview;
}

export async function createRecipe(input) {
  clearFoodBibleCaches();
  const userId = await currentUserId();
  const branchId = input.scope === "network" ? null : input.branchId;
  const recipeRow = await unwrap(
    requireClient().from("inventory_recipes").insert({
      name: input.name.trim(),
      normalized_name: normalizeText(input.name),
      name_en: input.nameEn?.trim() || null,
      name_ar: input.nameAr?.trim() || null,
      internal_name: input.internalName?.trim() || null,
      recipe_type: input.recipeType,
      menu_item_id: input.menuItemId || null,
      placement_group_id: input.placementGroupId || null,
      branch_id: branchId,
      output_quantity: input.outputQuantity,
      output_unit: input.outputUnit,
      portion_count: input.portionCount || null,
      portion_size: input.portionSize || null,
      portion_unit: input.portionUnit || null,
      created_by: userId,
      updated_by: userId,
      active: true,
    }).select().single(),
    "Create recipe",
  );
  const versionRow = await unwrap(
    requireClient().from("inventory_recipe_versions").insert({
      recipe_id: recipeRow.id,
      version_number: 1,
      effective_from: new Date().toISOString(),
      status: "draft",
      documentation: input.documentation || {},
      output_quantity: input.outputQuantity,
      output_unit: input.outputUnit,
      created_by: userId,
      updated_by: userId,
    }).select().single(),
    "Create recipe version",
  );
  return {
    recipe: mapRecipeRow(recipeRow),
    version: mapVersionRow(versionRow),
    lines: [],
    stages: [],
  };
}

export async function saveRecipeDraft(recipeId, payload) {
  clearFoodBibleCaches();
  const userId = await currentUserId();
  const client = requireClient();
  const recipePatch = {
    name: payload.name?.trim(),
    normalized_name: normalizeText(payload.name),
    name_en: payload.nameEn?.trim() || null,
    name_ar: payload.nameAr?.trim() || null,
    internal_name: payload.internalName?.trim() || null,
    recipe_type: payload.recipeType,
    menu_item_id: payload.menuItemId || null,
    placement_group_id: payload.placementGroupId || null,
    output_quantity: payload.outputQuantity,
    output_unit: payload.outputUnit,
    portion_count: payload.portionCount || null,
    portion_size: payload.portionSize || null,
    portion_unit: payload.portionUnit || null,
    updated_at: new Date().toISOString(),
    updated_by: userId,
  };
  if (payload.scope != null) {
    recipePatch.branch_id = payload.scope === "network" ? null : payload.branchId;
  }
  if (payload.heroImagePath !== undefined) {
    recipePatch.hero_image_path = payload.heroImagePath || null;
  }
  await unwrap(
    client.from("inventory_recipes").update(recipePatch).eq("id", recipeId).select().single(),
    "Update recipe",
  );

  let version = payload.version;
  if (version?.id) {
    const liveVersion = await unwrap(
      client.from("inventory_recipe_versions").select("id,status,version_number,recipe_id").eq("id", version.id).single(),
      "Fetch recipe version",
    );
    if (mustForkNewDraft(liveVersion.status)) {
      const latest = await unwrap(
        client.from("inventory_recipe_versions")
          .select("version_number")
          .eq("recipe_id", recipeId)
          .order("version_number", { ascending: false })
          .limit(1),
        "Fetch latest recipe version number",
      );
      const versionRow = await unwrap(
        client.from("inventory_recipe_versions").insert({
          recipe_id: recipeId,
          version_number: Number(latest?.[0]?.version_number || liveVersion.version_number || 0) + 1,
          effective_from: new Date().toISOString(),
          status: "draft",
          documentation: payload.documentation || {},
          output_quantity: payload.outputQuantity,
          output_unit: payload.outputUnit,
          portion_count: payload.portionCount || null,
          portion_size: payload.portionSize || null,
          portion_unit: payload.portionUnit || null,
          created_by: userId,
          updated_by: userId,
        }).select().single(),
        "Create forked recipe draft",
      );
      version = mapVersionRow(versionRow);
    } else {
      const versionRow = await unwrap(
        client.from("inventory_recipe_versions").update({
          documentation: payload.documentation || {},
          output_quantity: payload.outputQuantity,
          output_unit: payload.outputUnit,
          portion_count: payload.portionCount || null,
          portion_size: payload.portionSize || null,
          portion_unit: payload.portionUnit || null,
          updated_at: new Date().toISOString(),
          updated_by: userId,
        }).eq("id", version.id).select().single(),
        "Update recipe version",
      );
      version = mapVersionRow(versionRow);
    }
  } else {
    const versionRow = await unwrap(
      client.from("inventory_recipe_versions").insert({
        recipe_id: recipeId,
        version_number: 1,
        effective_from: new Date().toISOString(),
        status: "draft",
        documentation: payload.documentation || {},
        output_quantity: payload.outputQuantity,
        output_unit: payload.outputUnit,
        created_by: userId,
        updated_by: userId,
      }).select().single(),
      "Create recipe version",
    );
    version = mapVersionRow(versionRow);
  }

  await unwrap(
    client.from("inventory_recipe_stages").delete().eq("recipe_version_id", version.id),
    "Clear recipe stages",
  );
  await unwrap(
    client.from("inventory_recipe_version_lines").delete().eq("recipe_version_id", version.id),
    "Clear recipe lines",
  );

  const stageIdMap = new Map();
  for (const [index, stage] of (payload.stages || []).entries()) {
    const stageRow = await unwrap(
      client.from("inventory_recipe_stages").insert({
        recipe_version_id: version.id,
        name: stage.name.trim(),
        sort_order: index,
      }).select().single(),
      "Create recipe stage",
    );
    stageIdMap.set(stage.clientId || stage.id, stageRow.id);
  }

  const ingredientById = new Map((payload.ingredients || []).map((ingredient) => [ingredient.id, ingredient]));
  for (const [index, line] of (payload.lines || []).entries()) {
    if (!line.ingredientId && !line.subRecipeId) continue;
    const canonical = line.ingredientId
      ? computeCanonicalLine(line, ingredientById)
      : {
        canonicalQuantity: line.quantity,
        canonicalUnit: line.unit,
        yieldWasteFactor: 1 + (Number(line.wastePercentage || 0) / 100),
      };
    await unwrap(
      client.from("inventory_recipe_version_lines").insert({
        recipe_version_id: version.id,
        ingredient_id: line.ingredientId || null,
        sub_recipe_id: line.subRecipeId || null,
        quantity: line.quantity,
        unit: line.unit,
        canonical_quantity: canonical.canonicalQuantity,
        canonical_unit: canonical.canonicalUnit,
        yield_waste_factor: canonical.yieldWasteFactor,
        preparation_note: line.preparationNote || null,
        is_optional: Boolean(line.isOptional),
        waste_percentage: line.wastePercentage || 0,
        sort_order: index,
        stage_id: stageIdMap.get(line.stageId) || line.stageId || null,
      }),
      "Create recipe line",
    );
  }

  return fetchRecipeBundle(recipeId);
}

export async function fetchRecipeActivationContext(recipeId) {
  const client = requireClient();
  const pending = [recipeId];
  const seen = new Set();
  const recipes = [];
  const versions = [];
  const lines = [];
  while (pending.length) {
    const id = pending.shift();
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const recipe = await unwrap(
      client.from("inventory_recipes").select("*").eq("id", id).maybeSingle(),
      "Fetch activation recipe",
    );
    if (!recipe) continue;
    recipes.push(recipe);
    const recipeVersions = await fetchRecipeVersions([id]);
    versions.push(...recipeVersions);
    const recipeLines = await fetchRecipeLines(recipeVersions.map((version) => version.id));
    lines.push(...recipeLines);
    for (const line of recipeLines) {
      if (line.sub_recipe_id) pending.push(line.sub_recipe_id);
    }
  }
  const ingredientIds = [...new Set(lines.map((line) => line.ingredient_id).filter(Boolean))];
  const ingredients = ingredientIds.length
    ? await unwrap(
      client.from("inventory_ingredients").select("*").in("id", ingredientIds),
      "Fetch activation ingredients",
    )
    : [];
  return {
    recipe: recipes.find((row) => row.id === recipeId) || null,
    versions,
    lines,
    ingredients,
    allRecipes: recipes,
  };
}

export async function evaluateRecipeActivation(recipeId, options = {}) {
  const context = await fetchRecipeActivationContext(recipeId);
  if (!context.recipe) throw new Error("Recipe not found");
  return validateRecipeVersionForActivation({
    ...context,
    activationReason: options.reason || "",
    requireActivationPolicy: Boolean(options.requireActivationPolicy),
    documentation: options.documentation || {},
  });
}

export async function activateRecipeVersion(recipeId, { reason, source, documentation } = {}) {
  clearFoodBibleCaches();
  const evaluation = await evaluateRecipeActivation(recipeId, {
    reason,
    requireActivationPolicy: true,
    documentation,
  });
  if (!evaluation.ok) {
    const error = new Error(
      evaluation.blockers.map((item) => item.reason || item.code).filter(Boolean).join("; ")
      || "Activation blocked",
    );
    error.blockers = evaluation.blockers;
    error.evaluation = evaluation;
    throw error;
  }
  const versionId = evaluation.plan.activateVersionId;
  if (documentation && versionId) {
    const client = requireClient();
    const live = await unwrap(
      client.from("inventory_recipe_versions").select("documentation").eq("id", versionId).single(),
      "Fetch draft documentation before activation",
    );
    await unwrap(
      client.from("inventory_recipe_versions").update({
        documentation: { ...(live?.documentation || {}), ...documentation },
        updated_at: new Date().toISOString(),
      }).eq("id", versionId),
      "Store operational change acknowledgement",
    );
  }
  const result = await unwrap(
    requireClient().rpc("inventory_activate_recipe_version", {
      p_recipe_version_id: versionId,
      p_effective_from: new Date().toISOString(),
      p_reason: reason || source || evaluation.plan.reason,
    }),
    "Activate recipe version",
  );
  return { ...result, evaluation };
}

export async function linkRecipeToMenuItem(recipeId, { menuItemId, placementGroupId = null } = {}) {
  if (!recipeId || !menuItemId) throw new Error("Choose a menu item to link.");
  clearFoodBibleCaches();
  const client = requireClient();
  const userId = await currentUserId();
  const others = await unwrap(
    client.from("inventory_recipes")
      .select("id,name")
      .eq("menu_item_id", menuItemId)
      .neq("id", recipeId)
      .eq("active", true),
    "Check existing menu links",
  );
  if ((others || []).length) {
    throw new Error(`“${others[0].name}” is already linked to that menu item. Unlink it first.`);
  }
  const row = await unwrap(
    client.from("inventory_recipes").update({
      menu_item_id: menuItemId,
      placement_group_id: placementGroupId,
      updated_at: new Date().toISOString(),
      updated_by: userId,
    }).eq("id", recipeId).select().single(),
    "Link recipe to menu item",
  );
  return mapRecipeRow(row);
}

export async function setRecipeActive(recipeId, active) {
  clearFoodBibleCaches();
  const userId = await currentUserId();
  const row = await unwrap(
    requireClient().from("inventory_recipes").update({
      active: Boolean(active),
      updated_at: new Date().toISOString(),
      updated_by: userId,
    }).eq("id", recipeId).select().single(),
    "Update recipe status",
  );
  return mapRecipeRow(row);
}

export async function fetchInventoryStaffAccess() {
  if (staffAccessCache) return staffAccessCache;
  const capturedEpoch = inventoryCacheEpoch;
  const client = requireClient();
  const { data: authData, error: authError } = await client.auth.getUser();
  if (authError) throw new Error(`Resolve current user: ${authError.message}`);
  const email = authData?.user?.email?.toLowerCase();
  if (!email) {
    const access = {
      email: null,
      vaultRole: null,
      primaryBranchId: null,
      branchIds: [],
    };
    if (capturedEpoch === inventoryCacheEpoch) staffAccessCache = access;
    return access;
  }

  const staff = await unwrap(
    client.from("ask_nac_staff").select("vault_role, primary_branch_id").ilike("email", email).maybeSingle(),
    "Fetch inventory staff access",
  );

  const branchRows = await unwrap(
    client.from("ask_nac_user_branch_access").select("branch_id").ilike("email", email),
    "Fetch inventory branch access",
  );

  const branchIds = [
    ...new Set(
      [staff?.primary_branch_id, ...(branchRows || []).map((row) => row.branch_id)].filter(Boolean),
    ),
  ];

  const access = {
    email,
    vaultRole: staff?.vault_role || null,
    primaryBranchId: staff?.primary_branch_id || null,
    branchIds,
  };
  if (capturedEpoch === inventoryCacheEpoch) staffAccessCache = access;
  return access;
}

export function invoiceLineFingerprint(lines) {
  return buildInvoiceLineFingerprint(lines);
}

/** Food Bible stub. Do not invent a second cost policy; Truth reads cost_state directly. */
export async function fetchCanonicalCostContext() {
  return { costByCanonicalId: {}, reconcile: { newlyMapped: [] }, identities: [] };
}
