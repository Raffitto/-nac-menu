import fs from "fs";
import path from "path";

const manager = fs.readFileSync(path.join(__dirname, "MenuManager.jsx"), "utf8");
const bar = fs.readFileSync(path.join(__dirname, "MenuPublishStatusBar.jsx"), "utf8");
const diff = fs.readFileSync(path.join(__dirname, "../lib/menuPublishDiff.js"), "utf8");
const api = fs.readFileSync(path.join(__dirname, "../lib/menuApi.js"), "utf8");

describe("Menu Manager publish intelligence", () => {
  test("reuses publication ledger APIs instead of inventing parallel versioning", () => {
    expect(api).toContain("fetchLatestLivePublication");
    expect(api).toContain("listMenuPublications");
    expect(api).toContain("fetchCurrentBranchSnapshot");
    expect(api).toContain("restoreMenuPublication");
    expect(manager).toContain("useMenuPublishIntelligence");
    expect(manager).toContain("noteDraftChanged");
    expect(manager).not.toContain("draft_publications");
  });

  test("legacy edits open difference review instead of unsafe whole-branch publication", () => {
    expect(manager).toContain("noteDraftChanged");
    expect(manager).toContain("handleManualPublish");
    expect(manager).toContain("MenuPublishDiffSheet");
    expect(manager).toContain("const handleRetryPublish = handleManualPublish");
    const autoPublishCalls = (manager.match(/await publishCurrentMenu/g) || []).length;
    expect(autoPublishCalls).toBe(0); // neither confirm nor retry publishes a whole branch
  });

  test("changed indicators and preview/version UI are wired", () => {
    expect(manager).toContain("itemPublishBadge");
    expect(manager).toContain("mm-badge-publish");
    expect(manager).toContain("MenuPublishPreviewPanel");
    expect(manager).toContain("MenuVersionHistorySheet");
    expect(manager).toContain('label: "Preview Last Verified Snapshot"');
    expect(manager).toContain('label: "Preview Current Menu Records"');
    expect(manager).toContain('label: "View Menu Versions"');
  });

  test("restore is deferred in UI", () => {
    expect(manager).not.toContain("restoreMenuPublication(");
    const history = fs.readFileSync(
      path.join(__dirname, "menuPublish/MenuVersionHistorySheet.jsx"),
      "utf8",
    );
    expect(history).toContain("Version restore remains deferred");
  });

  test("status bar distinguishes waiting/publish/failed copy", () => {
    expect(bar).toContain("No private changes waiting");
    expect(bar).toContain("Review changes");
    expect(bar).toContain("Publish failed");
    expect(bar).toContain("Current records match verified version");
  });

  test("diff engine avoids raw sort_order dumps as primary UX", () => {
    expect(diff).toContain("Reordered");
    expect(diff).toContain("Position changed within");
    expect(diff).toContain("summarizeDiffForPublish");
  });

  test("natural interaction and sidebars remain present", () => {
    expect(manager).toContain("MenuCommandDock");
    expect(manager).toContain("MenuLassoLayer");
    expect(manager).toContain("MenuManagerDndProvider");
    expect(manager).not.toContain("arrange-mode-toggle");
  });
});
