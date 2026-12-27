import React, { Suspense, lazy, useEffect, useState } from "react";
import { BookOpen, ClipboardCheck, FileBarChart2, FileText, Printer } from "lucide-react";
import { supabase } from "../../lib/supabase";
import { recipePrintJob, sopPrintJob } from "../print/printJobs";
import {
  PRINT_CENTER_CATEGORIES,
  executiveBriefPrintJob,
  getCommercialSopTemplates,
} from "../print/commercialPrintJobs";
import PrintPreview from "../print/PrintPreview";
import { useLiveCommercialData } from "../hooks/useLiveCommercialData";
import { useWeeklyReporting } from "../hooks/useWeeklyReporting";
import { useExecutiveUnifiedExport } from "../hooks/useExecutiveUnifiedExport";
import { useRbac } from "../context/RbacContext";
import ExecutiveExportModal from "./ExecutiveExportModal";
import { BRANCH_OPTIONS } from "../config/foodicsImportTypes";
import { UNAVAILABLE_LABEL } from "../services/liveCommercialDataService";
import { buildLiveFinanceDraft, buildReconciliationPanel } from "../services/financeCenterService";
import {
  BAR_WORKBOOK_FILENAME,
  BOH_WORKBOOK_FILENAME,
  barWeeklyPrintJob,
  bohWeeklyPrintJob,
  buildBarWeeklyWorkbook,
  buildBohWeeklyWorkbook,
  buildFinancePnlWorkbook,
  buildWeeklyManagementWorkbook,
  departmentalPrintJob,
  downloadPhase1Workbook,
  financePnlPrintJob,
  weeklyManagementPrintJob,
} from "../services/phase1ExportService";
import "../styles/print-center.css";

const ExportCenter = lazy(() => import("../exportCenter/ExportCenter"));

const CATEGORY_ICONS = {
  recipes: BookOpen,
  checklists: ClipboardCheck,
  reports: FileBarChart2,
  management: FileText,
};

export default function PrintCenterView({ branchId = "khobar", onNavigate }) {
  const rbac = useRbac();
  const [category, setCategory] = useState("management");
  const [activeJob, setActiveJob] = useState(null);
  const [execModalOpen, setExecModalOpen] = useState(false);
  const [recipes, setRecipes] = useState([]);
  const [recipesStatus, setRecipesStatus] = useState("loading");
  const [phase1Status, setPhase1Status] = useState("");
  const { snapshot: weeklySnapshot, loading: weeklyLoading } = useWeeklyReporting({
    branchId,
    profile: rbac?.profile,
    enabled: Boolean(rbac?.profile),
  });

  const { snapshot, loading: commercialLoading } = useLiveCommercialData({
    branchId,
    days: 30,
    enabled: true,
  });

  const { busy, catalogItems, catalogLoading, loadUpsellCatalog, generatePdf } =
    useExecutiveUnifiedExport({
      dashboardRange: "30d",
      menuSessions: snapshot?.menuRollup?.qrScans || 0,
    });

  useEffect(() => {
    let active = true;
    async function loadRecipes() {
      if (!supabase) {
        if (active) setRecipesStatus("unavailable");
        return;
      }
      try {
        const { data, error } = await supabase
          .from("inventory_recipes")
          .select("id,name,recipe_type,output_quantity,output_unit,portion_count,portion_size,portion_unit,active")
          .eq("active", true)
          .order("name", { ascending: true })
          .limit(24);
        if (!active) return;
        if (error || !Array.isArray(data) || data.length === 0) {
          setRecipes([]);
          setRecipesStatus("unavailable");
          return;
        }
        setRecipes(data);
        setRecipesStatus("ready");
      } catch {
        if (active) {
          setRecipes([]);
          setRecipesStatus("unavailable");
        }
      }
    }
    loadRecipes();
    return () => {
      active = false;
    };
  }, []);

  const sopTemplates = getCommercialSopTemplates();

  const openRecipePrint = (recipe) => {
    const job = recipePrintJob(
      [
        {
          name: recipe.name,
          category: recipe.recipe_type || UNAVAILABLE_LABEL,
          yieldQuantity: recipe.output_quantity ?? null,
          yieldUnit: recipe.output_unit || null,
          portionCount: recipe.portion_count ?? null,
          portionSize: recipe.portion_size ?? null,
          portionUnit: recipe.portion_unit || null,
          operationallyActive: Boolean(recipe.active),
          ingredients: [],
          sourceDocument: "NAC Food Bible Catalog",
        },
      ],
      branchId,
    );
    setActiveJob(job);
  };

  const openSopChecklistPrint = (templateId) => {
    // Always pass null for run so Print Center prints clean operational checklists, never fictional rehearsals.
    setActiveJob(sopPrintJob(templateId, null));
  };

  const openExecutiveBriefPrint = () => {
    setActiveJob(executiveBriefPrintJob(snapshot, branchId));
  };

  const handleOpenUnifiedPdf = () => {
    setExecModalOpen(true);
    loadUpsellCatalog(branchId);
  };

  const handleGenerateUnifiedPdf = async (opts) => {
    await generatePdf(opts);
    setExecModalOpen(false);
  };

  const exportWeeklyExcel = async () => {
    if (!weeklySnapshot) return;
    setPhase1Status("Preparing Weekly Management Excel…");
    try {
      const buffer = await buildWeeklyManagementWorkbook(weeklySnapshot);
      await downloadPhase1Workbook(buffer, "NAC-Weekly-Management-" + weeklySnapshot.weekEnding + ".xlsx");
      setPhase1Status("Weekly Management workbook downloaded.");
    } catch {
      setPhase1Status("Weekly Management Excel export failed.");
    }
  };

  const exportBohExcel = async () => {
    if (!weeklySnapshot) return;
    setPhase1Status("Preparing BOH workbook…");
    try {
      const buffer = await buildBohWeeklyWorkbook(weeklySnapshot);
      await downloadPhase1Workbook(buffer, BOH_WORKBOOK_FILENAME);
      setPhase1Status("BOH Weekly Report downloaded.");
    } catch {
      setPhase1Status("BOH Excel export failed.");
    }
  };

  const exportBarExcel = async () => {
    if (!weeklySnapshot) return;
    setPhase1Status("Preparing Bar workbook…");
    try {
      const buffer = await buildBarWeeklyWorkbook(weeklySnapshot);
      await downloadPhase1Workbook(buffer, BAR_WORKBOOK_FILENAME);
      setPhase1Status("Bar Weekly Report downloaded.");
    } catch {
      setPhase1Status("Bar Excel export failed.");
    }
  };

  const exportBothDepartmentWorkbooks = async () => {
    if (!weeklySnapshot) return;
    setPhase1Status("Preparing BOH and Bar workbooks…");
    try {
      const boh = await buildBohWeeklyWorkbook(weeklySnapshot);
      const bar = await buildBarWeeklyWorkbook(weeklySnapshot);
      await downloadPhase1Workbook(boh, BOH_WORKBOOK_FILENAME);
      await downloadPhase1Workbook(bar, BAR_WORKBOOK_FILENAME);
      setPhase1Status("BOH and Bar weekly workbooks downloaded.");
    } catch {
      setPhase1Status("Department workbook export failed.");
    }
  };

  const exportFinanceExcel = async () => {
    if (!weeklySnapshot) return;
    setPhase1Status("Preparing Finance P&L Excel…");
    try {
      const draft = buildLiveFinanceDraft(weeklySnapshot);
      const recon = buildReconciliationPanel({
        rows: weeklySnapshot.reconciliation.rows,
        weekDates: weeklySnapshot.windows.week.dates,
      });
      const buffer = await buildFinancePnlWorkbook(weeklySnapshot, draft, recon);
      await downloadPhase1Workbook(buffer, "NAC-Khobar-PnL-" + weeklySnapshot.weekEnding + ".xlsx");
      setPhase1Status("Finance P&L workbook downloaded.");
    } catch {
      setPhase1Status("Finance Excel export failed.");
    }
  };

  return (
    <section className="nac-print-center nac-ent-page" data-testid="print-center-view" aria-label="Centralized Print Center">
      <header className="nac-pc-header">
        <div>
          <p className="nac-pc-kicker">NAC Hospitality OS · Centralized Print Center</p>
          <h1>Print &amp; Document Hub</h1>
          <p className="nac-pc-sub">Primary commercial figures use completed-order Ex-VAT Net Sales.</p>
          <p className="nac-pc-sub">
            Print-ready recipes, operational checklists, departmental reports, and executive documents from connected sources.
          </p>
          <p className="nac-ent-muted">Branded previews use the NAC enterprise document system. Missing figures stay Unavailable.</p>
        </div>
      </header>

      <nav className="nac-pc-tabs" role="tablist" aria-label="Print Center document categories">
        {PRINT_CENTER_CATEGORIES.map((cat) => {
          const Icon = CATEGORY_ICONS[cat.id] || Printer;
          const active = category === cat.id;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={"nac-pc-tab" + (active ? " is-active" : "")}
              onClick={() => setCategory(cat.id)}
              data-testid={"print-center-tab-" + cat.id}
            >
              <Icon size={15} aria-hidden="true" />
              {cat.label}
            </button>
          );
        })}
      </nav>

      {/* 1. Management Documents */}
      {category === "management" ? (
        <div className="nac-pc-grid" data-testid="print-center-section-management">
          <article className="nac-pc-card">
            <div>
              <p className="nac-pc-card-kicker">Management Document · Live Connected Data</p>
              <h3>Executive Commercial Brief</h3>
              <p>
                Structured print-ready brief covering Net Sales, Covers, Average Check, Cash-Up vs. Foodics variance,
                top menu &amp; staff performers, and data availability. Missing financial lines display as{" "}
                <strong>{UNAVAILABLE_LABEL}</strong>.
              </p>
            </div>
            <div className="nac-pc-actions">
              <button
                type="button"
                className="nac-pc-btn"
                onClick={openExecutiveBriefPrint}
                disabled={commercialLoading}
                data-testid="print-executive-brief-btn"
              >
                <Printer size={14} /> Preview &amp; Print Brief
              </button>
            </div>
          </article>

          <article className="nac-pc-card">
            <div>
              <p className="nac-pc-card-kicker">Weekly Management · Same immutable snapshot</p>
              <h3>Weekly Management Report (GM)</h3>
              <p>Sunday–Saturday draft pack with MTD, YTD, matched prior year, coverage, and exceptions.</p>
            </div>
            <div className="nac-pc-actions">
              <button type="button" className="nac-pc-btn" disabled={!weeklySnapshot || weeklyLoading} onClick={() => setActiveJob(weeklyManagementPrintJob(weeklySnapshot))}>
                <Printer size={14} /> Print / PDF
              </button>
              <button type="button" className="nac-pc-btn nac-pc-btn--secondary" disabled={!weeklySnapshot || weeklyLoading} onClick={exportWeeklyExcel}>
                Export Excel (.xlsx)
              </button>
            </div>
          </article>

          <article className="nac-pc-card">
            <div>
              <p className="nac-pc-card-kicker">John's Weekly Department Workbooks</p>
              <h3>BOH Weekly Report · 6 sheets</h3>
              <p>Official BOH wastage, transfer, and staff meal workbook for the previous completed Sunday–Saturday week.</p>
            </div>
            <div className="nac-pc-actions">
              <button type="button" className="nac-pc-btn" disabled={!weeklySnapshot || weeklyLoading} onClick={() => setActiveJob(bohWeeklyPrintJob(weeklySnapshot))}>
                <Printer size={14} /> Print / PDF
              </button>
              <button type="button" className="nac-pc-btn nac-pc-btn--secondary" disabled={!weeklySnapshot || weeklyLoading} onClick={exportBohExcel}>
                Download Excel
              </button>
            </div>
          </article>

          <article className="nac-pc-card">
            <div>
              <p className="nac-pc-card-kicker">John's Weekly Department Workbooks</p>
              <h3>Bar Weekly Report · 5 sheets</h3>
              <p>Official Bar wastage and transfer workbook. Unmapped departments stay in exceptions.</p>
            </div>
            <div className="nac-pc-actions">
              <button type="button" className="nac-pc-btn" disabled={!weeklySnapshot || weeklyLoading} onClick={() => setActiveJob(barWeeklyPrintJob(weeklySnapshot))}>
                <Printer size={14} /> Print / PDF
              </button>
              <button type="button" className="nac-pc-btn nac-pc-btn--secondary" disabled={!weeklySnapshot || weeklyLoading} onClick={exportBarExcel}>
                Download Excel
              </button>
              <button type="button" className="nac-pc-btn nac-pc-btn--secondary" disabled={!weeklySnapshot || weeklyLoading} onClick={exportBothDepartmentWorkbooks}>
                Generate Both Workbooks (BOH + Bar)
              </button>
            </div>
          </article>

          <article className="nac-pc-card">
            <div>
              <p className="nac-pc-card-kicker">Departmental Packs · pending owner/Finance KPI signoff</p>
              <h3>GM, FOH, BOH, Bar, Reception</h3>
              <p>Proposed departmental packs from the same weekly snapshot.</p>
            </div>
            <div className="nac-pc-actions">
              {["gm", "foh", "boh", "bar", "reception"].map((id) => (
                <button
                  key={id}
                  type="button"
                  className="nac-pc-btn nac-pc-btn--secondary"
                  disabled={!weeklySnapshot || weeklyLoading}
                  onClick={() => setActiveJob(departmentalPrintJob(weeklySnapshot, id))}
                >
                  Print {id.toUpperCase()}
                </button>
              ))}
            </div>
          </article>

          <article className="nac-pc-card">
            <div>
              <p className="nac-pc-card-kicker">Finance Center · Official 128-line P&amp;L</p>
              <h3>Income Statement &amp; Reconciliation</h3>
              <p>Rows 9–136. Unmapped lines stay Unavailable. No profit inferred from revenue alone.</p>
            </div>
            <div className="nac-pc-actions">
              <button
                type="button"
                className="nac-pc-btn"
                disabled={!weeklySnapshot || weeklyLoading}
                onClick={() => {
                  const draft = buildLiveFinanceDraft(weeklySnapshot);
                  const recon = buildReconciliationPanel({
                    rows: weeklySnapshot.reconciliation.rows,
                    weekDates: weeklySnapshot.windows.week.dates,
                  });
                  setActiveJob(financePnlPrintJob(weeklySnapshot, draft, recon));
                }}
              >
                <Printer size={14} /> Print / PDF
              </button>
              <button type="button" className="nac-pc-btn nac-pc-btn--secondary" disabled={!weeklySnapshot || weeklyLoading} onClick={exportFinanceExcel}>
                Export Excel (.xlsx)
              </button>
            </div>
          </article>

          {phase1Status ? <p className="nac-pc-sub" role="status">{phase1Status}</p> : null}

          <article className="nac-pc-card">
            <div>
              <p className="nac-pc-card-kicker">Management PDF Engine · Reused</p>
              <h3>Unified Executive PDF Report</h3>
              <p>
                Generates the full multi-section executive PDF (sales mix, review funnel, staff upsell focus, and branch
                summary) via the existing executive PDF engine.
              </p>
            </div>
            <div className="nac-pc-actions">
              <button
                type="button"
                className="nac-pc-btn"
                onClick={handleOpenUnifiedPdf}
                disabled={busy}
                data-testid="open-unified-pdf-btn"
              >
                <FileText size={14} /> Configure &amp; Export PDF
              </button>
            </div>
          </article>
        </div>
      ) : null}

      {/* 2. Recipes & Food Bible */}
      {category === "recipes" ? (
        <div data-testid="print-center-section-recipes">
          <div className="nac-pc-grid">
            <article className="nac-pc-card">
              <div>
                <p className="nac-pc-card-kicker">Food Bible · Full Recipe &amp; Drink Spec Engine</p>
                <h3>Kitchen &amp; Bar Spec Sheets</h3>
                <p>
                  Uses the canonical <code>recipePrintJob</code> and <code>drinkPrintJob</code> print templates. Open Food
                  Bible for full multi-recipe batch printing with ingredients, allergens, and plating notes.
                </p>
              </div>
              <div className="nac-pc-actions">
                {onNavigate ? (
                  <button
                    type="button"
                    className="nac-pc-btn"
                    onClick={() => onNavigate("food-bible")}
                  >
                    <BookOpen size={14} /> Open Food Bible
                  </button>
                ) : null}
              </div>
            </article>

            {recipesStatus === "ready"
              ? recipes.slice(0, 8).map((r) => (
                  <article key={r.id} className="nac-pc-card">
                    <div>
                      <p className="nac-pc-card-kicker">{r.recipe_type || "Recipe"}</p>
                      <h3>{r.name}</h3>
                      <p>
                        Yield: {r.output_quantity != null ? r.output_quantity + " " + (r.output_unit || "") : UNAVAILABLE_LABEL}
                        {" · "}
                        Portions: {r.portion_count != null ? r.portion_count : UNAVAILABLE_LABEL}
                      </p>
                    </div>
                    <div className="nac-pc-actions">
                      <button
                        type="button"
                        className="nac-pc-btn nac-pc-btn--secondary"
                        onClick={() => openRecipePrint(r)}
                      >
                        <Printer size={14} /> Print Spec
                      </button>
                    </div>
                  </article>
                ))
              : (
                  <article className="nac-pc-card">
                    <div>
                      <p className="nac-pc-card-kicker">Live Recipe Catalog</p>
                      <h3>Quick Recipe Specs</h3>
                      <p>
                        {recipesStatus === "loading"
                          ? "Loading active recipes from Food Bible…"
                          : "Direct recipe catalog quick-list is " + UNAVAILABLE_LABEL + ". Use Food Bible for full recipe printing."}
                      </p>
                    </div>
                  </article>
                )}
          </div>
        </div>
      ) : null}

      {/* 3. Operational Checklists & SOPs */}
      {category === "checklists" ? (
        <div className="nac-pc-grid" data-testid="print-center-section-checklists">
          {sopTemplates.map((tpl) => (
            <article key={tpl.id} className="nac-pc-card">
              <div>
                <p className="nac-pc-card-kicker">Operational Checklist · {tpl.version}</p>
                <h3>{tpl.title}</h3>
                <p>
                  Source: {tpl.sourceFilename} · {tpl.groupCount} inspection areas. Prints as a clean, blank shift
                  checklist ready for MOD walkthrough and sign-off.
                </p>
              </div>
              <div className="nac-pc-actions">
                <button
                  type="button"
                  className="nac-pc-btn"
                  onClick={() => openSopChecklistPrint(tpl.id)}
                  data-testid={"print-sop-" + tpl.id}
                >
                  <Printer size={14} /> Print Blank Checklist
                </button>
              </div>
            </article>
          ))}
        </div>
      ) : null}

      {/* 4. Operational Reports (Reuses ExportCenter, staffPerformancePdf & reviewSummaryPdfExport) */}
      {category === "reports" ? (
        <div className="nac-pc-embedded-reports" data-testid="print-center-section-reports">
          <Suspense fallback={<p className="nac-pc-sub">Loading Operational Reports &amp; Export Center…</p>}>
            <ExportCenter />
          </Suspense>
        </div>
      ) : null}

      {activeJob ? <PrintPreview job={activeJob} onClose={() => setActiveJob(null)} /> : null}

      <ExecutiveExportModal
        open={execModalOpen}
        onCancel={() => setExecModalOpen(false)}
        onGenerate={handleGenerateUnifiedPdf}
        busy={busy}
        dashboardRange="30d"
        catalogItems={catalogItems}
        catalogLoading={catalogLoading}
        defaultBranch={branchId}
        onBranchChange={loadUpsellCatalog}
        branchOptions={BRANCH_OPTIONS}
      />
    </section>
  );
}
