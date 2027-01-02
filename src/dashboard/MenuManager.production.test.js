import fs from "fs";
import path from "path";

const dashboardDir = path.resolve(__dirname);
const componentSource = fs.readFileSync(
  path.join(dashboardDir, "MenuManager.jsx"),
  "utf8",
);
const placementEditorSource = fs.readFileSync(
  path.join(dashboardDir, "MenuItemPlacementEditor.jsx"),
  "utf8",
);
const cssSource = fs.readFileSync(
  path.join(dashboardDir, "styles/menu-manager.css"),
  "utf8",
);

describe("MenuManager production layout and loading contract", () => {
  test("publish metadata sits above a dedicated editor body", () => {
    expect(componentSource).toContain('className="mm-top-shell"');
    expect(componentSource).toContain("MenuPublishStatusBar");
    expect(componentSource).toContain("mm-body");
    expect(componentSource).toMatch(/className=\{`mm-body \$\{menuSidebarCollapsed/);
    expect(cssSource).toMatch(/\.mm\s*\{[^}]*flex-direction:\s*column/s);
    expect(cssSource).toMatch(/\.mm-body\s*\{[^}]*display:\s*flex/s);
    expect(cssSource).toMatch(/\.mm-main\s*\{[^}]*min-width:\s*0/s);
  });

  test("initial category and item query failures cannot leave a silent blank editor", () => {
    expect(componentSource).toContain("await withDeadline(loadMenuForCategory(firstCategoryId), 12000, \"Menu items did not load.\")");
    expect(componentSource).toContain("if (itemErr) throw itemErr");
    expect(componentSource).toContain("MENU_CATALOGUE_SELECT");
    expect(componentSource).toMatch(/\.select\(MENU_CATALOGUE_SELECT\)/);
    const catalogueSelect = componentSource.match(/const MENU_CATALOGUE_SELECT = \[([\s\S]*?)\]\.join/);
    expect(catalogueSelect).toBeTruthy();
    expect(catalogueSelect[1]).not.toMatch(/\bsku\b/);
    expect(catalogueSelect[1]).toMatch(/name_en/);
    const catalogueColumns = catalogueSelect[1]
      .split(",")
      .map((part) => part.replace(/["'\s]/g, ""))
      .filter(Boolean);
    const allowedCatalogueColumns = [
      "id",
      "branch_id",
      "name_en",
      "name_ar",
      "price",
      "calories",
      "image",
      "active",
      "section_id",
      "sort_order",
      "sold_out",
      "featured",
      "new_item",
      "vegetarian",
      "vegan",
      "hidden_until",
      "placement_group_id",
    ];
    expect(catalogueColumns).toEqual(allowedCatalogueColumns);
    expect(catalogueColumns).not.toContain("desc_en");
    expect(catalogueColumns).not.toContain("desc_ar");
    expect(componentSource).toContain("menuLoadRequestRef");
  });

  test("menu manager delegates placement editing to the chip-based editor", () => {
    expect(componentSource).toContain('import MenuItemPlacementEditor from "./MenuItemPlacementEditor"');
    expect(componentSource).toContain("<MenuItemPlacementEditor");
    expect(componentSource).toContain("buildExtraPlacementsFromMembers");
    expect(componentSource).toContain("hydratePlacementCategoryIds");
    expect(componentSource).toContain("reorderPlacementRows");
    expect(componentSource).toContain(
      "validatePlacements(\n        primaryPlacement,\n        extraPlacements,\n        sectionsCatalog,",
    );
    expect(componentSource).not.toContain("mm-placement-extra-row");
  });

  test("placement editor uses chip cards with inline add and edit pickers", () => {
    expect(placementEditorSource).toContain('data-testid="primary-placement-chip"');
    expect(placementEditorSource).toContain('data-testid="add-placement-button"');
    expect(placementEditorSource).toContain("PlacementPicker");
    expect(placementEditorSource).toContain("onMoveExtraPlacement");
    expect(cssSource).toMatch(/\.mm-placement-chip\s*\{/);
    expect(cssSource).toMatch(/\.mm-placement-picker\s*\{/);
  });

  test("create is explicit and edits use isolated private content API", () => {
    expect(componentSource).toContain("createMenuItemPlacements({");
    expect(componentSource).toContain("saveMenuItemDraft({");
    expect(componentSource).not.toContain("updateMenuItemPlacements({");
    expect(componentSource).toContain("stagePrivateItemEdit({");
    expect(componentSource).toContain("unsupportedItemEditorChanges");
    expect(componentSource).not.toContain("publishCurrentMenu(");
    expect(componentSource).toContain("MenuPublishDiffSheet");
    expect(componentSource).toContain("Create hidden menu item?");
    expect(componentSource).toContain("extraSectionIds");
  });

  test("backward compatibility normalizes linked members without category ids", () => {
    expect(componentSource).toContain(
      "hydratePlacementCategoryIds(\n        buildExtraPlacementsFromMembers(",
    );
    expect(placementEditorSource).toContain("collectUsedPlacementKeys");
  });

  test("guest highlight toggle reuses featured field", () => {
    expect(componentSource).toContain("Highlight on Guest Menu");
    expect(componentSource).toContain("featured: Boolean(editingItem.featured)");
    expect(componentSource).toContain('className="mm-badge mm-badge-featured">Highlighted</span>');
  });

  test("section add-item flow uses destination-first modal and placement API", () => {
    expect(componentSource).toContain('import MenuAddItemModal from "./MenuAddItemModal"');
    expect(componentSource).toContain("openAddItemChooser(section)");
    expect(componentSource).toContain("addExistingItemsToSection");
    expect(componentSource).toContain("buildMenuItemCatalogue");
    expect(componentSource).toContain("noteDraftChanged");
    expect(componentSource).toContain("onChooseCreateNew={() =>");
    expect(componentSource).toContain("<MenuItemPlacementEditor");
  });

  test("placing catalogue items saves draft and refreshes publish intelligence", () => {
    expect(componentSource).toContain("noteDraftChanged");
    expect(componentSource).toContain("addExistingItemsToSection");
    expect(componentSource).toContain("They remain hidden until activated.");
  });

  test("visibility changes use selected-placement drafts in staging and atomic linked availability in production", () => {
    expect(componentSource).toContain("saveMenuItemDraft({");
    expect(componentSource).toContain("isStagingCatalogueMode()");
    const visibilitySave = componentSource.slice(
      componentSource.indexOf("const handleSaveVisibility"),
      componentSource.indexOf("const handleDuplicateItem"),
    );
    expect(visibilitySave).toContain("isStagingCatalogueMode()");
    expect(visibilitySave).toContain("saveMenuItemDraft");
    expect(visibilitySave).not.toContain("applyMenuItemVisibility(");
    expect(componentSource).toContain("applyLinkedMenuAvailability({");
    expect(componentSource).toContain("LINKED_AVAILABILITY_UNAVAILABLE");
    expect(cssSource).toMatch(/@media \(max-width: 768px\)[\s\S]*\.mm-editor-footer/);
  });

  test("iPhone Menu Manager uses one-column cards and keeps Save above the keyboard", () => {
    expect(componentSource).toContain("useKeyboardInset");
    expect(componentSource).toContain("--mm-keyboard-inset");
    expect(componentSource).toContain('data-testid="menu-manager-workspace"');
    expect(cssSource).toMatch(/@media \(max-width: 768px\)[\s\S]*\.mm-item-grid[\s\S]*grid-template-columns:\s*1fr/);
    expect(cssSource).toMatch(/@media \(max-width: 768px\)[\s\S]*\.mm-item-card-name[\s\S]*white-space:\s*normal/);
    expect(cssSource).toMatch(/@media \(max-width: 768px\)[\s\S]*--mm-keyboard-inset/);
    expect(cssSource).toMatch(/@media \(max-width: 768px\)[\s\S]*overflow-x:\s*hidden/);
  });

  test("iPhone Menu Manager lists compact full-width rows with reachable search", () => {
    expect(componentSource).toContain('className="mm-item-card-copy"');
    expect(componentSource).toContain('className="mm-item-card-copy-top"');
    expect(cssSource).toMatch(
      /@media \(max-width: 768px\)[\s\S]*\.mm-item-card-img-wrap[\s\S]*width:\s*52px[\s\S]*height:\s*52px/,
    );
    expect(cssSource).not.toMatch(
      /@media \(max-width: 768px\)[\s\S]*\.mm-item-card-img-wrap \{ height: 168px/,
    );
    expect(cssSource).toMatch(
      /@media \(max-width: 768px\)[\s\S]*\.mm-search-bar[\s\S]*position:\s*sticky/,
    );
    expect(cssSource).toMatch(
      /@media \(max-width: 768px\)[\s\S]*\.mm-item-card[\s\S]*touch-action:\s*pan-y/,
    );
    expect(cssSource).toMatch(
      /@media \(max-width: 768px\)[\s\S]*\.mm-editor-footer-actions \.mm-btn-primary[\s\S]*flex:\s*1/,
    );
    expect(cssSource).toMatch(
      /@media \(max-width: 768px\)[\s\S]*\.mm-search-input[\s\S]*color:\s*#1d2c30/,
    );
    expect(cssSource).toMatch(
      /@media \(max-width: 768px\)[\s\S]*\.mm-cat-list[\s\S]*flex-direction:\s*row/,
    );
    expect(cssSource).toMatch(
      /@media \(max-width: 768px\)[\s\S]*\.mm-editor[\s\S]*flex-direction:\s*column/,
    );
    expect(cssSource).toMatch(
      /@media \(max-width: 768px\)[\s\S]*\.mm-item-card-actions \.mm-item-action-btn:not\(\[aria-label="Change guest menu visibility"\]\)/,
    );
    expect(componentSource).toContain("useKeyboardInset");
  });

  test("mobile Menu Manager category heading stays dark on the light canvas", () => {
    const enterpriseCss = fs.readFileSync(
      path.join(dashboardDir, "theme/enterpriseDesignSystem.css"),
      "utf8",
    );
    expect(cssSource).toMatch(/@media \(max-width: 768px\)[\s\S]*\.admin-shell \.mm h2\.mm-topbar-title[\s\S]*color:\s*#1d2c30/);
    expect(enterpriseCss).toMatch(/admin-shell--menu-page \.mm h2/);
    expect(enterpriseCss).toMatch(/color:\s*#1d2c30/);
  });

  test("iPhone Menu Manager hides the collapsed Nav reveal so the list can start higher", () => {
    const adminCss = fs.readFileSync(
      path.join(dashboardDir, "styles/admin-dashboard.css"),
      "utf8",
    );
    expect(adminCss).toMatch(
      /admin-shell--menu-page \.admin-sidebar-mobile-reveal \{ display: none; \}/,
    );
  });
});
