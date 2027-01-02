import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  Loader2,
  Plus,
  Search,
  X,
} from "lucide-react";
import {
  fetchFoodBibleOverview,
  fetchInventoryStaffAccess,
  fetchRecipeBundle,
} from "../lib/inventoryApi";
import {
  flattenSelectedRecipeTrees,
  recipePdfFilename,
  recipesPdfBytes,
  fetchHeroImageDataUrl,
  snapshotFromRecipeRecord,
  triggerPdfDownload,
} from "./recipePdfExport";
import {
  buildFoodBibleSummary,
  CATALOGUE_SCOPES,
  READINESS,
  READINESS_LABELS,
  canManageBranchRecipes,
  canManageNetworkRecipes,
  filterFoodBibleRows,
  foodBibleCostCell,
  formatRecipeTimestamp,
  friendlyRecipeError,
  guestMenuStatusLabel,
  isLiveKitchenRow,
  recipeTypeLabel,
} from "./foodBible";
import PrintPreview from "../dashboard/print/PrintPreview";
import {recipePrintJob} from "../dashboard/print/printJobs";
import FoodBibleCard from "./FoodBibleCard";
import { formatSar } from "./costTrust";
import { popCardTarget } from "./foodBibleCardNav";
import { inventoryWorkspaceScopeKey } from "./inventoryWorkspaceScope";
import "./foodBibleCatalogue.css";

const READINESS_FILTERS = [
  { id: "all", label: "All" },
  { id: READINESS.MISSING, label: "Missing recipe" },
  { id: READINESS.DRAFT, label: "In progress" },
  { id: READINESS.READY, label: "Complete" },
  { id: READINESS.NEEDS_ATTENTION, label: "Needs attention" },
];

const CATALOGUE_FILTERS = [
  { id: CATALOGUE_SCOPES.KITCHEN, label: "Live kitchen" },
  { id: CATALOGUE_SCOPES.COMPONENTS, label: "Prepared components" },
  { id: CATALOGUE_SCOPES.DRINKS, label: "Drinks / packaged" },
  { id: CATALOGUE_SCOPES.ARCHIVED, label: "Archived" },
  { id: CATALOGUE_SCOPES.REVIEW, label: "Needs review / menu link" },
  { id: CATALOGUE_SCOPES.ALL, label: "All identities" },
];

// A new branch owns a new catalogue, selection, editor and request lifecycle.
export default function FoodBibleView(props) {
  return <FoodBibleCatalogue key={inventoryWorkspaceScopeKey(props)} {...props} />;
}

function FoodBibleCatalogue({
  branchId,
  onOpenIngredients,
  initialTarget = null,
  enablePrint = false,
  onInitialTargetHandled,
}) {
  const [overview, setOverview] = useState(null);
  const [access, setAccess] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [catalogueError, setCatalogueError] = useState("");
  const [showDetails, setShowDetails] = useState(false);
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [readinessFilter, setReadinessFilter] = useState("all");
  const [catalogueFilter, setCatalogueFilter] = useState(CATALOGUE_SCOPES.KITCHEN);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [editorStack, setEditorStack] = useState([]);
  const bundleCacheRef = useRef(new Map());
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [downloadBusy, setDownloadBusy] = useState("");
  const [printJob,setPrintJob] = useState(null);
  const printScopeRef=useRef(null);
  printScopeRef.current={branchId,enablePrint};
  useEffect(()=>{setPrintJob(null);},[branchId,enablePrint]);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportType, setExportType] = useState("recipe_book");
  const [exportScope, setExportScope] = useState("selected");
  const [visibleCount, setVisibleCount] = useState(80);
  const [narrow, setNarrow] = useState(false);
  const listWrapRef = useRef(null);
  const toastTimer = useRef(null);

  const canEditBranch = canManageBranchRecipes(access, branchId);
  const canEditNetwork = canManageNetworkRecipes(access);
  const canEdit = canEditBranch || canEditNetwork;

  const requestId = useRef(0);
  const mounted = useRef(false);
  const refresh = useCallback(async ({ force = true } = {}) => {
    const id = ++requestId.current;
    setLoading(true);
    setCatalogueError("");
    try {
      const [data, staffAccess] = await Promise.all([
        fetchFoodBibleOverview({ branchId, forceRefresh: force }),
        fetchInventoryStaffAccess().catch(() => null),
      ]);
      if (id !== requestId.current) return;
      if (!data || !Array.isArray(data.rows)) throw new Error("Catalogue source did not return recipe rows.");
      setOverview(data);
      setAccess(staffAccess);
    } catch (err) {
      if (id === requestId.current) setCatalogueError(friendlyRecipeError(err, "Could not load Food Bible."));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [branchId]);

  useEffect(() => {
    mounted.current = true;
    setOverview(null);
    setAccess(null);
    refresh({ force: false });
    return () => {
      mounted.current = false;
      requestId.current++;
      if (toastTimer.current) window.clearTimeout(toastTimer.current);
    };
  }, [refresh]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const media = window.matchMedia("(max-width: 760px)");
    const onChange = () => setNarrow(media.matches);
    onChange();
    if (media.addEventListener) media.addEventListener("change", onChange);
    else media.addListener(onChange);
    return () => {
      if (media.removeEventListener) media.removeEventListener("change", onChange);
      else media.removeListener(onChange);
    };
  }, []);

  useEffect(() => {
    if (!initialTarget?.menuItemId || !(overview?.rows || []).length) return;
    const row = overview.rows.find(
      (entry) => entry.menuItemId === initialTarget.menuItemId,
    );
    if (row) {
      bundleCacheRef.current = new Map();
      setEditorStack([row]);
    }
    onInitialTargetHandled?.();
  }, [initialTarget, overview?.rows, onInitialTargetHandled]);

  const categories = useMemo(() => {
    const values = new Set();
    for (const row of overview?.rows || []) {
      if (row.categoryName) values.add(row.categoryName);
    }
    return [...values].sort((a, b) => a.localeCompare(b));
  }, [overview?.rows]);

  const filtered = useMemo(
    () => filterFoodBibleRows(overview?.rows || [], {
      search,
      readiness: readinessFilter,
      category: categoryFilter,
      catalogue: catalogueFilter,
    }),
    [overview?.rows, search, readinessFilter, categoryFilter, catalogueFilter],
  );

  useEffect(() => {
    setVisibleCount(narrow ? 30 : 80);
  }, [search, readinessFilter, categoryFilter, catalogueFilter, narrow]);

  const pageSize = narrow ? 30 : 80;
  const visibleRows = filtered.slice(0, visibleCount);

  const summary = overview?.summary || (overview ? buildFoodBibleSummary(overview.rows) : {
    totalMenuItems: 0,
    liveKitchenItems: 0,
    complete: 0,
    incomplete: 0,
    inProgress: 0,
    missing: 0,
    needsAttention: 0,
    mapped: 0,
    coveragePct: null,
    fullyCosted: 0,
    partiallyCosted: 0,
    uncosted: 0,
    costCoveragePct: null,
  });
  // Action errors (exports, printing) are independent of catalogue health.
  const sourceUnavailable = !loading && !overview;
  const liveKitchenRows = (overview?.rows || []).filter(isLiveKitchenRow);
  const costEvaluated = (row) => row.cost != null || row.costTrustStatus != null || row.costCompletenessPct != null;
  const evaluatedCostRows = liveKitchenRows.filter(costEvaluated).length;
  // The catalogue API intentionally omits cost state. A null field is not proof
  // of a missing price; only show coverage when every kitchen row was assessed.
  const costAssessmentComplete = liveKitchenRows.length > 0 && evaluatedCostRows === liveKitchenRows.length;
  const liveKitchenTotal = Number(summary.liveKitchenItems ?? summary.totalMenuItems ?? 0);
  const recipeCoverageUnavailable = sourceUnavailable
    || liveKitchenTotal <= 0
    || summary.coveragePct == null
    || !Number.isFinite(Number(summary.coveragePct));
  const costCoverageUnavailable = sourceUnavailable
    || !costAssessmentComplete
    || liveKitchenTotal <= 0
    || summary.costCoveragePct == null
    || !Number.isFinite(Number(summary.costCoveragePct));
  const countMetric = (value) => (loading && !overview ? "…" : sourceUnavailable ? "—" : value);
  const recipeCoverageLabel = loading && !overview
    ? "…"
    : recipeCoverageUnavailable
      ? "Unavailable"
      : `${summary.coveragePct}%`;
  const costCoverageLabel = loading && !overview
    ? "…"
    : costCoverageUnavailable
      ? "Unavailable"
      : `${summary.costCoveragePct}%`;

  const costCountMetric = (value) => loading && !overview ? "…" : !costAssessmentComplete || sourceUnavailable ? "—" : value;

  const editorTarget = editorStack[editorStack.length - 1] || null;

  const openEditor = (row) => {
    bundleCacheRef.current = new Map();
    setEditorStack([row]);
  };

  const closeEditor = () => {
    setEditorStack([]);
  };

  const goBack = () => {
    setEditorStack((stack) => popCardTarget(stack));
  };

  const openComponent = (next) => {
    if (typeof window !== "undefined" && window.history?.pushState) {
      window.history.pushState({ foodBibleCard: true }, "");
    }
    setEditorStack((stack) => [...stack, next]);
  };

  useEffect(() => {
    if (!editorStack.length) return undefined;
    const onPop = () => {
      setEditorStack((stack) => popCardTarget(stack));
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [editorStack.length]);

  const showToast = (message) => {
    setNotice(message);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setNotice(""), 2800);
  };

  const handleSaved = async () => {
    if (!mounted.current) return;
    showToast("Recipe saved.");
    refresh();
  };

  const ingredientById = useMemo(
    () => new Map((overview?.ingredients || []).map((ingredient) => [ingredient.id, ingredient])),
    [overview?.ingredients],
  );
  const recipeById = useMemo(
    () => new Map((overview?.recipes || []).map((recipe) => [recipe.id, recipe])),
    [overview?.recipes],
  );

  const loadBundle = useCallback(async (recipeId) => {
    if (!recipeId) return null;
    if (!bundleCacheRef.current.has(recipeId)) {
      bundleCacheRef.current.set(recipeId, fetchRecipeBundle(recipeId));
    }
    return bundleCacheRef.current.get(recipeId);
  }, []);

  const snapshotFromBundle = useCallback(async (rowHint, bundle) => {
    const recipe = bundle?.recipe;
    return snapshotFromRecipeRecord({
      row: {
        ...rowHint,
        displayName: rowHint?.displayName || recipe?.name,
        recipeType: recipe?.recipeType || rowHint?.recipeType,
        kind: rowHint?.kind || (recipe?.recipeType === "menu_item" ? "menu_item" : "component"),
        outputQuantity: recipe?.outputQuantity,
        outputUnit: recipe?.outputUnit,
        heroImagePath: recipe?.heroImagePath || null,
      },
      lines: bundle?.lines || [],
      documentation: bundle?.version?.documentation || {},
      version: bundle?.version,
      ingredientById,
      recipeById,
      generatedAt: new Date().toISOString(),
      imageDataUrl: await fetchHeroImageDataUrl(recipe?.heroImagePath),
    });
  }, [ingredientById, recipeById]);

  const snapshotTreeForRoots = useCallback(async (rootRows) => {
    const linesByRecipeId = {};
    const bundles = {};
    const load = async (id) => {
      if (!id || bundles[id]) return;
      const bundle = await loadBundle(id);
      bundles[id] = bundle;
      linesByRecipeId[id] = bundle?.lines || [];
      for (const line of linesByRecipeId[id]) {
        if (line.subRecipeId) await load(line.subRecipeId);
      }
    };
    for (const row of rootRows) await load(row.recipeId);
    const order = flattenSelectedRecipeTrees(rootRows.map((row) => row.recipeId), linesByRecipeId);
    const rootById = new Map(rootRows.map((row) => [row.recipeId, row]));
    return Promise.all(order.map((id) => snapshotFromBundle(rootById.get(id) || { recipeId: id, kind: "component" }, bundles[id])));
  }, [loadBundle, snapshotFromBundle]);

  const downloadSnapshots = (snapshots, filename, { combined = false, mode = "recipe_book" } = {}) => {
    if (!snapshots.length) {
      setError("Select at least one recipe with documented ingredients.");
      return;
    }
    const title = mode === "food_bible"
      ? "NAC Food Bible"
      : combined ? "NAC Recipe Book" : snapshots[0].name;
    const bytes = recipesPdfBytes(snapshots, { title, mode });
    triggerPdfDownload(bytes, filename);
    showToast(`Downloaded ${snapshots.length} ${mode === "food_bible" ? "Food Bible" : "Recipe Book"} page${snapshots.length === 1 ? "" : "s"}.`);
  };

  const rootsForScope = (scope) => {
    if (scope === "current") {
      const current = editorStack[0] || filtered.find((row) => selectedKeys.has(row.identityKey) && row.recipeId);
      return current?.recipeId ? [current] : [];
    }
    if (scope === "selected") {
      return filtered.filter((row) => selectedKeys.has(row.identityKey) && row.recipeId);
    }
    return (overview?.rows || []).filter((row) => (
      (catalogueFilter === CATALOGUE_SCOPES.KITCHEN
        ? row.kind === "menu_item" && row.guestStatus === "live"
        : true)
      && row.recipeId
    ));
  };

  const runExport = async ({ mode, scope, busyKey }) => {
    const roots = rootsForScope(scope);
    if (!roots.length) {
      setError(scope === "selected" ? "Select at least one recipe." : "No current recipe to export.");
      return;
    }
    setDownloadBusy(busyKey || scope);
    try {
      const snapshots = await snapshotTreeForRoots(roots);
      if (!mounted.current) return;
      downloadSnapshots(snapshots, recipePdfFilename(roots[0].displayName || "recipes", {
        combined: snapshots.length > 1,
        mode,
      }), { combined: snapshots.length > 1, mode });
      setExportOpen(false);
    } catch (err) {
      if (mounted.current) setError(friendlyRecipeError(err, "Could not download recipes."));
    } finally {
      if (mounted.current) setDownloadBusy("");
    }
  };

  const handleDownloadRow = async (row) => {
    if (!row.recipeId) {
      setError("This menu item does not have a recipe yet.");
      return;
    }
    setDownloadBusy(row.identityKey);
    try {
      const snapshots = await snapshotTreeForRoots([row]);
      if (!mounted.current) return;
      downloadSnapshots(snapshots, recipePdfFilename(row.displayName, { mode: "recipe_book" }), { mode: "recipe_book" });
    } catch (err) {
      if (mounted.current) setError(friendlyRecipeError(err, "Could not download recipe."));
    } finally {
      if (mounted.current) setDownloadBusy("");
    }
  };

  const preparePrint = async (roots) => {
    if(!enablePrint || downloadBusy)return;
    if(!roots.length){setError("Select at least one documented recipe.");return;}
    const requested=printScopeRef.current;
    setDownloadBusy("print");
    try{
      const snapshots=await snapshotTreeForRoots(roots);
      if(!mounted.current || !printScopeRef.current.enablePrint || printScopeRef.current.branchId!==requested.branchId)return;
      setPrintJob({branchId:requested.branchId,job:recipePrintJob(snapshots,requested.branchId)});
      setExportOpen(false);
    }catch(err){if(mounted.current)setError(friendlyRecipeError(err,"Could not prepare recipe print preview."));}
    finally{if(mounted.current)setDownloadBusy("");}
  };
  const handleDownloadSelected = async () => runExport({ mode: exportType, scope: "selected", busyKey: "selected" });
  const handleDownloadFoodBible = async () => runExport({ mode: "food_bible", scope: "book", busyKey: "bible" });

  const selectable = filtered.filter((row) => row.recipeId);
  const allFilteredSelected = selectable.length > 0 && selectable.every((row) => selectedKeys.has(row.identityKey));

  const toggleSelect = (key) => {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (allFilteredSelected) {
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        selectable.forEach((row) => next.delete(row.identityKey));
        return next;
      });
      return;
    }
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      selectable.forEach((row) => next.add(row.identityKey));
      return next;
    });
  };


  return (
    <section className="inv-food-bible" data-testid="food-bible-view">
      {error ? (
        <div className="inv-banner inv-banner--error">
          <AlertTriangle size={18} />
          <span>{error}</span>
          <button type="button" aria-label="Dismiss message" onClick={() => setError("")}>
            <X size={16} />
          </button>
        </div>
      ) : null}
      {notice ? (
        <div className="fb-toast" data-testid="food-bible-toast" role="status">
          <CheckCircle2 size={16} />
          <span>{notice}</span>
        </div>
      ) : null}

      <div className="inv-fb-source" data-testid="food-bible-catalogue-source" role="status">
        <div>
          <span className={`inv-fb-source-dot ${sourceUnavailable || catalogueError ? "is-warning" : loading ? "is-loading" : "is-ready"}`} aria-hidden="true" />
          <strong>{sourceUnavailable ? "Catalogue unavailable" : catalogueError ? "Showing last loaded catalogue" : loading ? "Loading catalogue" : "Catalogue loaded"}</strong>
          <span>{sourceUnavailable || catalogueError ? "Recipe counts are not refreshed." : loading ? "Reading recipes and menu links…" : "Live kitchen identities, not individual menu placements."}</span>
        </div>
        <button type="button" className="inv-button inv-button--secondary" onClick={() => refresh()} disabled={loading}>
          {loading ? "Loading…" : catalogueError ? "Retry catalogue" : "Refresh catalogue"}
        </button>
      </div>
      <div className="inv-fb-summary inv-fb-primary-summary" aria-label="Kitchen recipe overview">
        <article data-testid="food-bible-metric-total">
          <strong>{countMetric(summary.liveKitchenItems ?? summary.totalMenuItems)}</strong>
          <span>Live kitchen items</span>
        </article>
        <article data-testid="food-bible-metric-coverage">
          <strong>{recipeCoverageLabel}</strong>
          <span>Recipe link coverage</span>
        </article>
        <article data-testid="food-bible-metric-complete">
          <strong>{countMetric(summary.complete)}</strong>
          <span>Catalogue complete</span>
        </article>
        <article data-testid="food-bible-metric-missing">
          <strong>{countMetric(summary.missing)}</strong>
          <span>Missing recipe</span>
        </article>
      </div>
      <details className="inv-fb-audit">
        <summary><strong>Recipe mapping & review</strong><span>Working recipe documentation, not production approval</span></summary>
        <div className="inv-fb-summary inv-fb-detail-summary">
          <article data-testid="food-bible-metric-mapped">
            <strong>{countMetric(summary.mapped ?? "—")}</strong>
            <span>Mapped</span>
          </article>
          <article data-testid="food-bible-metric-progress">
            <strong>{countMetric(summary.needsAttention ?? "—")}</strong>
            <span>Needs attention</span>
          </article>
          <article>
            <strong>{countMetric(summary.inProgress ?? "—")}</strong>
            <span>In progress</span>
          </article>
          <article data-testid="food-bible-metric-review">
            <strong>{countMetric(summary.needsReview ?? "—")}</strong>
            <span>Needs review / link</span>
          </article>
        </div>
      </details>
      <details className="inv-fb-audit inv-fb-cost-audit" data-testid="food-bible-cost-health">
        <summary>
          <div>
            <strong>Recipe cost coverage</strong>
            <span data-testid="food-bible-cost-source">
              {loading && !overview ? "Loading…" : !costAssessmentComplete ? (evaluatedCostRows > 0 ? "Partial cost evidence; full coverage unavailable" : "Cost evidence not supplied to this catalogue") : "Catalogue cost assessment"}
            </span>
          </div>
          <strong data-testid="food-bible-metric-cost-coverage">{costCoverageLabel}</strong>
        </summary>
        {!costAssessmentComplete ? <p className="inv-fb-source-note">Cost fields are not available for every live recipe. Check Inventory Truth for the verified ingredient cost source; this is not a zero-cost finding.</p> : null}
        <div className="inv-fb-summary inv-fb-detail-summary">
          <article data-testid="food-bible-metric-costed">
            <strong>{costCountMetric(summary.fullyCosted ?? "—")}</strong>
            <span>Fully costed</span>
          </article>
          <article>
            <strong>{costCountMetric(summary.partiallyCosted ?? "—")}</strong>
            <span>Partially costed</span>
          </article>
          <article>
            <strong>{costCountMetric(summary.uncosted ?? "—")}</strong>
            <span>Uncosted / missing cost</span>
          </article>
        </div>
      </details>

      <div className="inv-ingredients-toolbar">
        <div className="inv-ingredients-search">
          <Search size={16} aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search menu items and recipes"
            aria-label="Search Food Bible"
            data-testid="food-bible-search-input"
          />
        </div>
        <label className="inv-ingredients-filter">
          <span>Documentation status</span>
          <select
            value={readinessFilter}
            onChange={(event) => setReadinessFilter(event.target.value)}
            data-testid="food-bible-readiness-filter"
          >
            {READINESS_FILTERS.map((filter) => (
              <option key={filter.id} value={filter.id}>{filter.label}</option>
            ))}
          </select>
        </label>
        <label className="inv-ingredients-filter">
          <span>Catalogue</span>
          <select
            value={catalogueFilter}
            onChange={(event) => setCatalogueFilter(event.target.value)}
            data-testid="food-bible-menu-filter"
          >
            {CATALOGUE_FILTERS.map((filter) => (
              <option key={filter.id} value={filter.id}>{filter.label}</option>
            ))}
          </select>
        </label>
        <label className="inv-ingredients-filter">
          <span>Category</span>
          <select
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
            data-testid="food-bible-category-filter"
          >
            <option value="all">All categories</option>
            {categories.map((category) => (
              <option key={category} value={category}>{category}</option>
            ))}
          </select>
        </label>
        <div className="fb-export">
          <button
            type="button"
            className="inv-button inv-button--secondary"
            onClick={() => setExportOpen((open) => !open)}
            data-testid="food-bible-export-button"
          >
            <Download size={16} /> Export
          </button>
          {exportOpen ? (
            <div className="fb-export__sheet" data-testid="food-bible-export-sheet" role="dialog" aria-label="Export recipes">
              <p>Type</p>
              <div className="fb-export__choices">
                <button type="button" className={exportType === "recipe_book" ? "is-active" : ""} data-testid="food-bible-export-type-recipe_book" onClick={() => setExportType("recipe_book")}>Recipe Book</button>
                <button type="button" className={exportType === "food_bible" ? "is-active" : ""} data-testid="food-bible-export-type-food_bible" onClick={() => setExportType("food_bible")}>Food Bible</button>
              </div>
              <p>Scope</p>
              <div className="fb-export__choices">
                <button type="button" className={exportScope === "current" ? "is-active" : ""} data-testid="food-bible-export-scope-current" onClick={() => setExportScope("current")}>Current item</button>
                <button type="button" className={exportScope === "selected" ? "is-active" : ""} data-testid="food-bible-export-scope-selected" onClick={() => setExportScope("selected")}>Selected items</button>
                <button type="button" className={exportScope === "book" ? "is-active" : ""} data-testid="food-bible-export-scope-book" onClick={() => setExportScope("book")}>Full current book</button>
              </div>
              <button
                type="button"
                className="inv-button inv-button--primary"
                data-testid="food-bible-export-confirm"
                disabled={Boolean(downloadBusy)}
                onClick={() => runExport({ mode: exportType, scope: exportScope, busyKey: "export" })}
              >
                {downloadBusy ? "Preparing…" : "Download"}
              </button>
              {enablePrint&&<button type="button" className="inv-button inv-button--secondary" disabled={Boolean(downloadBusy)} onClick={()=>preparePrint(exportScope==="book"?rootsForScope("book"):rootsForScope(exportScope))}>Print / Export selected scope</button>}
              {enablePrint&&<button type="button" className="inv-button inv-button--ghost" disabled={Boolean(downloadBusy)} onClick={()=>preparePrint(filtered.filter(row=>row.recipeId))}>Print filtered recipes</button>}
              <button type="button" className="inv-button inv-button--ghost" data-testid="download-selected-recipes-button" onClick={handleDownloadSelected}>Download selected</button>
              <button type="button" className="inv-button inv-button--ghost" data-testid="download-food-bible-button" onClick={handleDownloadFoodBible}>Download Food Bible</button>
            </div>
          ) : null}
        </div>
        {canEdit ? (
          <button
            type="button"
            className="inv-button inv-button--primary"
            onClick={() => openEditor({ kind: "new_component" })}
            data-testid="create-component-recipe-button"
          >
            <Plus size={16} /> New component
          </button>
        ) : null}
      </div>

      {enablePrint&&printJob?.branchId===branchId&&<PrintPreview job={printJob.job} onClose={()=>setPrintJob(null)}/>}
      <div className="inv-fb-list-heading">
        <p className="inv-ingredients-count" data-testid="food-bible-result-count">
          {loading && !overview ? "Loading Food Bible…" : sourceUnavailable ? "Catalogue read failed — retry" : `${filtered.length} item${filtered.length === 1 ? "" : "s"}`}
          {overview && !canEdit ? " · Read-only access" : ""}
        </p>
        {overview ? <button type="button" className="inv-button inv-button--secondary" aria-pressed={showDetails} onClick={() => setShowDetails((value) => !value)} data-testid="food-bible-details-toggle">{showDetails ? "Hide recipe details" : "Show recipe details"}</button> : null}
      </div>

      {loading && !overview ? (
        <div className="inv-ingredients-state" data-testid="food-bible-loading-state">
          <Loader2 size={22} className="inv-spin" aria-hidden="true" />
          Loading Food Bible…
        </div>
      ) : sourceUnavailable ? (
        <div className="inv-ingredients-state" role="alert">
          <p>Catalogue could not be loaded. Existing recipes have not been removed.</p>
          {catalogueError ? <p>{catalogueError}</p> : null}
          <button type="button" className="inv-button" onClick={() => refresh()}>Retry</button>
        </div>
      ) : !loading && filtered.length === 0 && (overview?.rows || []).length === 0 ? (
        <div className="inv-ingredients-state" data-testid="food-bible-empty-state">
          <BookOpen size={28} aria-hidden="true" />
          <p>No recipes have been documented yet.</p>
          {!overview?.hasActiveIngredients ? (
            <p>Add ingredients in Ingredient Master before documenting recipes.</p>
          ) : null}
          {canEdit ? (
            <div className="inv-fb-empty-actions">
              {!overview?.hasActiveIngredients && onOpenIngredients ? (
                <button type="button" className="inv-button inv-button--secondary" onClick={onOpenIngredients}>
                  Open Ingredient Master
                </button>
              ) : null}
              <button
                type="button"
                className="inv-button inv-button--primary"
                onClick={() => openEditor(filtered[0] || { kind: "menu_item", readiness: READINESS.MISSING })}
                data-testid="start-documenting-recipes-button"
              >
                Start documenting recipes
              </button>
            </div>
          ) : null}
        </div>
      ) : filtered.length === 0 ? (
        <div className="inv-ingredients-state" data-testid="food-bible-filter-empty-state">
          <p>No items match your search or filters.</p>
        </div>
      ) : (
        <div className="inv-ingredients-table-wrap" ref={listWrapRef}>
          <table className={`inv-ingredients-table inv-fb-table${showDetails ? " inv-fb-table--expanded" : ""}`} aria-label="Recipe catalogue">
            <thead>
              <tr>
                <th scope="col">
                  <label className="inv-ingredients-checkbox">
                    <input
                      type="checkbox"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAll}
                      aria-label="Select all recipes"
                      data-testid="food-bible-select-all"
                    />
                    All
                  </label>
                </th>
                <th scope="col">Menu item / recipe</th>
                <th scope="col">Category</th>
                <th scope="col">Documentation status</th>
                <th scope="col">Cost / portion</th>
                {showDetails ? <>
                  <th scope="col">Type</th>
                  <th scope="col">Menu status</th>
                  <th scope="col">Yield</th>
                  <th scope="col">Lines</th>
                  <th scope="col">Last updated</th>
                </> : null}
                <th scope="col"><span className="inv-sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => {
                const costCell = foodBibleCostCell(row);
                return (
                <tr key={row.identityKey} data-testid={`food-bible-row-${row.identityKey}`}>
                  <td className="inv-fb-select-cell">
                    <input
                      type="checkbox"
                      checked={selectedKeys.has(row.identityKey)}
                      disabled={!row.recipeId}
                      onChange={() => toggleSelect(row.identityKey)}
                      aria-label={`Select ${row.displayName}`}
                      data-testid={`select-recipe-${row.identityKey}`}
                    />
                  </td>
                  <td className="inv-fb-name-cell">
                    <strong>{row.displayName}</strong>
                    {row.displayNameAr ? <div className="inv-ingredients-note">{row.displayNameAr}</div> : null}
                    {row.recipeName && row.recipeName !== row.displayName ? (
                      <div className="inv-ingredients-note">{row.recipeName}</div>
                    ) : null}
                    {row.placementSummary ? (
                      <div className="inv-ingredients-note">{row.placementSummary}</div>
                    ) : row.placements?.length > 1 ? (
                      <div className="inv-ingredients-note">
                        Appears in {row.placements.length} menu placements
                      </div>
                    ) : null}
                  </td>
                  <td data-label="Category">{row.categoryName}</td>
                  <td data-label="Documentation status">
                    <span className={`inv-status-pill inv-status-pill--${row.readiness}`}>
                      {READINESS_LABELS[row.readiness]}
                    </span>
                  </td>
                  <td data-label="Cost / portion">
                    {costEvaluated(row) ? (
                      <><span className={`inv-status-pill inv-status-pill--${row.costTrustStatus === "TRUSTED" && costCell.portion != null ? "ready" : "missing"}`}>
                        {costCell.trust || costCell.label}
                      </span>{costCell.portion != null ? <div>{formatSar(costCell.portion)}</div> : null}</>
                    ) : <span className="inv-status-pill inv-status-pill--missing">Unavailable</span>}
                  </td>
                  {showDetails ? <>
                    <td data-label="Type">{recipeTypeLabel(row.recipeType)}</td>
                    <td data-label="Menu status">{row.guestStatus ? guestMenuStatusLabel(row.guestStatus) : "—"}</td>
                    <td data-label="Yield">{row.yieldSummary}</td>
                    <td data-label="Lines">{row.lineCount == null ? "—" : row.lineCount}</td>
                    <td data-label="Last updated">{formatRecipeTimestamp(row.updatedAt)}</td>
                  </> : null}
                  <td className="inv-fb-actions-cell">
                    <div className="inv-fb-row-actions">
                      {row.recipeId ? (
                        <button
                          type="button"
                          className="inv-button inv-button--ghost inv-ingredients-edit"
                          onClick={() => handleDownloadRow(row)}
                          data-testid={`download-recipe-${row.identityKey}`}
                        >
                          Download PDF
                        </button>
                      ) : null}
                      {enablePrint&&row.recipeId?<button type="button" className="inv-button inv-button--ghost inv-ingredients-edit" disabled={Boolean(downloadBusy)} onClick={()=>preparePrint([row])}>Print recipe</button>:null}
                      {canEdit ? (
                        <button
                          type="button"
                          className="inv-button inv-button--ghost inv-ingredients-edit"
                          onClick={() => openEditor(row)}
                          data-testid={`open-recipe-editor-${row.identityKey}`}
                        >
                          {row.recipeId ? "Open card" : "Document"}
                        </button>
                      ) : row.recipeId ? (
                        <button
                          type="button"
                          className="inv-button inv-button--ghost inv-ingredients-edit"
                          onClick={() => openEditor(row)}
                          data-testid={`open-recipe-editor-${row.identityKey}`}
                        >
                          View card
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          {filtered.length > visibleRows.length ? (
            <button
              type="button"
              className="inv-button inv-button--secondary inv-fb-load-more"
              onClick={() => setVisibleCount((count) => count + pageSize)}
              data-testid="food-bible-load-more"
            >
              Show more ({filtered.length - visibleRows.length} remaining)
            </button>
          ) : null}
        </div>
      )}

      {editorTarget ? (
        <FoodBibleCard
          branchId={branchId}
          target={editorTarget}
          overview={overview}
          canEdit={canEdit}
          onClose={closeEditor}
          onBack={editorStack.length > 1 ? goBack : null}
          breadcrumb={editorStack.map((entry) => entry.displayName).filter(Boolean)}
          getBundle={loadBundle}
          onSaved={handleSaved}
          onOpenRecipe={openComponent}
        />
      ) : null}
    </section>
  );
}
