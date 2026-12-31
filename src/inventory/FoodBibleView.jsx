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
  fetchCanonicalCostContext,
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
  recipeTypeLabel,
} from "./foodBible";
import PrintPreview from "../dashboard/print/PrintPreview";
import {recipePrintJob} from "../dashboard/print/printJobs";
import FoodBibleCard from "./FoodBibleCard";
import { formatSar } from "./costTrust";
import { popCardTarget } from "./foodBibleCardNav";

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

export default function FoodBibleView({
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
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [readinessFilter, setReadinessFilter] = useState("all");
  const [catalogueFilter, setCatalogueFilter] = useState(CATALOGUE_SCOPES.KITCHEN);
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [editorStack, setEditorStack] = useState([]);
  const bundleCacheRef = useRef(new Map());
  const [costAsOf, setCostAsOf] = useState(() => new Date().toISOString().slice(0, 10));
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
  const refresh = useCallback(async ({ force = true } = {}) => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    try {
      const [data, staffAccess] = await Promise.all([
        fetchFoodBibleOverview({ branchId, asOf: costAsOf, forceRefresh: force }),
        fetchInventoryStaffAccess().catch(() => null),
      ]);
      if (id !== requestId.current) return;
      setOverview({ ...data, costByCanonicalId: data.costByCanonicalId || {} });
      setAccess(staffAccess);
      fetchCanonicalCostContext({ branchId, asOf: `${costAsOf}T23:59:59+03:00` })
        .then((costContext) => {
          if (id !== requestId.current) return;
          setOverview((current) => current ? {
            ...current,
            costByCanonicalId: costContext.costByCanonicalId || {},
          } : current);
        })
        .catch(() => {});
    } catch (err) {
      if (id === requestId.current) setError(friendlyRecipeError(err, "Could not load Food Bible."));
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [branchId, costAsOf]);

  useEffect(() => {
    setOverview(null);
    setAccess(null);
    refresh({ force: false });
    return () => { requestId.current++; };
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

  const summary = overview?.summary || {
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
  };
  const sourceUnavailable = !loading && (Boolean(error) || !overview);
  const liveKitchenTotal = Number(summary.liveKitchenItems ?? summary.totalMenuItems ?? 0);
  const recipeCoverageUnavailable = sourceUnavailable
    || liveKitchenTotal <= 0
    || summary.coveragePct == null
    || !Number.isFinite(Number(summary.coveragePct));
  const costCoverageUnavailable = sourceUnavailable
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
    showToast("Recipe saved.");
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
      downloadSnapshots(snapshots, recipePdfFilename(roots[0].displayName || "recipes", {
        combined: snapshots.length > 1,
        mode,
      }), { combined: snapshots.length > 1, mode });
      setExportOpen(false);
    } finally {
      setDownloadBusy("");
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
      downloadSnapshots(snapshots, recipePdfFilename(row.displayName, { mode: "recipe_book" }), { mode: "recipe_book" });
    } finally {
      setDownloadBusy("");
    }
  };

  const preparePrint = async (roots) => {
    if(!enablePrint || downloadBusy)return;
    if(!roots.length){setError("Select at least one documented recipe.");return;}
    const requested=printScopeRef.current;
    setDownloadBusy("print");
    try{
      const snapshots=await snapshotTreeForRoots(roots);
      if(!printScopeRef.current.enablePrint || printScopeRef.current.branchId!==requested.branchId)return;
      setPrintJob({branchId:requested.branchId,job:recipePrintJob(snapshots,requested.branchId)});
      setExportOpen(false);
    }catch(err){setError(friendlyRecipeError(err,"Could not prepare recipe print preview."));}
    finally{setDownloadBusy("");}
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

      <div className="inv-fb-summary">
        <article data-testid="food-bible-metric-total">
          <strong>{countMetric(summary.liveKitchenItems ?? summary.totalMenuItems)}</strong>
          <span>Live kitchen items</span>
        </article>
        <article data-testid="food-bible-metric-mapped">
          <strong>{countMetric(summary.mapped)}</strong>
          <span>Mapped</span>
        </article>
        <article data-testid="food-bible-metric-complete">
          <strong>{countMetric(summary.complete)}</strong>
          <span>Recipe complete</span>
        </article>
        <article data-testid="food-bible-metric-progress">
          <strong>{countMetric(summary.needsAttention ?? summary.incomplete ?? summary.inProgress)}</strong>
          <span>Needs attention</span>
        </article>
        <article data-testid="food-bible-metric-missing">
          <strong>{countMetric(summary.missing)}</strong>
          <span>Missing recipe</span>
        </article>
        <article data-testid="food-bible-metric-review">
          <strong>{countMetric(summary.needsReview || 0)}</strong>
          <span>Needs review / link</span>
        </article>
        <article data-testid="food-bible-metric-coverage">
          <strong>{recipeCoverageLabel}</strong>
          <span>Recipe coverage</span>
        </article>
      </div>

      <div className="inv-fb-summary" data-testid="food-bible-cost-health">
        <article data-testid="food-bible-metric-costed">
          <strong>{countMetric(summary.fullyCosted || 0)}</strong>
          <span>Fully costed</span>
        </article>
        <article>
          <strong>{countMetric(summary.partiallyCosted || 0)}</strong>
          <span>Partially costed</span>
        </article>
        <article>
          <strong>{countMetric(summary.uncosted ?? summary.liveKitchenItems ?? 0)}</strong>
          <span>Uncosted / missing cost</span>
        </article>
        <article data-testid="food-bible-metric-cost-coverage">
          <strong>{costCoverageLabel}</strong>
          <span>Cost coverage</span>
        </article>
      </div>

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
          <span>Cost as of</span>
          <input
            type="date"
            value={costAsOf}
            onChange={(event) => setCostAsOf(event.target.value)}
            data-testid="food-bible-cost-as-of"
          />
        </label>
        <label className="inv-ingredients-filter">
          <span>Recipe status</span>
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
      <p className="inv-ingredients-count" data-testid="food-bible-result-count">
        {loading ? "Loading Food Bible…" : error && !overview ? "Catalogue read failed — retry" : `${filtered.length} item${filtered.length === 1 ? "" : "s"}`}
        {!loading && !canEdit ? " · Read-only access" : ""}
      </p>

      {loading && !overview ? (
        <div className="inv-ingredients-state" data-testid="food-bible-loading-state">
          <Loader2 size={22} className="inv-spin" aria-hidden="true" />
          Loading Food Bible…
        </div>
      ) : error && !overview ? (
        <div className="inv-ingredients-state" role="alert">
          <p>Catalogue could not be loaded. Existing recipes have not been removed.</p>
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
          <table className="inv-ingredients-table inv-fb-table">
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
                <th scope="col">Recipe status</th>
                <th scope="col">Cost status</th>
                <th scope="col">Cost / portion</th>
                <th scope="col">Type</th>
                <th scope="col">Menu status</th>
                <th scope="col">Yield</th>
                <th scope="col">Lines</th>
                <th scope="col">Last updated</th>
                <th scope="col"><span className="inv-sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row) => {
                const costCell = foodBibleCostCell(row);
                return (
                <tr key={row.identityKey} data-testid={`food-bible-row-${row.identityKey}`}>
                  <td>
                    <input
                      type="checkbox"
                      checked={selectedKeys.has(row.identityKey)}
                      disabled={!row.recipeId}
                      onChange={() => toggleSelect(row.identityKey)}
                      aria-label={`Select ${row.displayName}`}
                      data-testid={`select-recipe-${row.identityKey}`}
                    />
                  </td>
                  <td>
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
                  <td>{row.categoryName}</td>
                  <td>
                    <span className={`inv-status-pill inv-status-pill--${row.readiness}`}>
                      {READINESS_LABELS[row.readiness]}
                    </span>
                  </td>
                  <td>
                    <span className="inv-status-pill inv-status-pill--missing">
                      {costCell.trust || costCell.label}
                    </span>
                  </td>
                  <td>
                    {costCell.portion != null ? formatSar(costCell.portion) : "—"}
                  </td>
                  <td>{recipeTypeLabel(row.recipeType)}</td>
                  <td>{row.guestStatus ? guestMenuStatusLabel(row.guestStatus) : "—"}</td>
                  <td>{row.yieldSummary}</td>
                  <td>{row.lineCount == null ? "—" : row.lineCount}</td>
                  <td>{formatRecipeTimestamp(row.updatedAt)}</td>
                  <td>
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
