import { mkdtempSync, writeFileSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "path";
import {
  loadPublishedCatalogue,
  quotePublishedLine,
  resetPublishedCatalogueCache,
} from "./publishedCatalogue";

const catalogue = {
  branchId: "khobar",
  items: [{ id: "latte", name_en: "Latte", price: "24 SAR", branch_id: "khobar", active: true }],
  addOns: [{ id: "oat", name_en: "Oat", price: "4 SAR" }],
  itemAddons: [{ item_id: "latte", addon_id: "oat" }],
};

function writeCatalogue(file, next, secondsAhead) {
  writeFileSync(file, JSON.stringify(next));
  const later = new Date(Date.now() + secondsAhead * 1000);
  utimesSync(file, later, later);
}

test("a published price change is quoted without copying the catalogue row", () => {
  resetPublishedCatalogueCache();
  const dir = mkdtempSync(path.join(tmpdir(), "nac-catalogue-"));
  const file = path.join(dir, "menu.json");
  writeCatalogue(file, catalogue, 5);
  const first = loadPublishedCatalogue(file);
  const quoted = quotePublishedLine(first, { itemId: "latte", quantity: 2, modifierIds: ["oat"] });
  expect(quoted).toMatchObject({ ok: true, copied: false, catalogueItemId: "latte", lineMinor: 5600, source: "published_catalogue" });
  const snapshot = { lineMinor: quoted.lineMinor };
  writeCatalogue(file, { ...catalogue, items: [{ ...catalogue.items[0], price: "30 SAR" }] }, 20);
  const next = loadPublishedCatalogue(file);
  expect(next).not.toBe(first);
  expect(quotePublishedLine(next, { itemId: "latte", quantity: 1 }).unitMinor).toBe(3000);
  expect(snapshot.lineMinor).toBe(5600);
  expect(quotePublishedLine(next, { itemId: "latte", quantity: 1, modifierIds: ["honey"] }).reason).toBe("modifier_not_available");
  expect(quotePublishedLine(next, { itemId: "missing", quantity: 1 }).reason).toBe("item_not_in_menu");
  const draft = {
    ...catalogue,
    items: [
      { ...catalogue.items[0], publication: "draft", price: "99 SAR" },
      { id: "riyadh-latte", name_en: "Latte", price: "24 SAR", branch_id: "riyadh", publication: "published", calories: 120, allergens: ["milk"], daypart: "breakfast", portion: "small" },
    ],
  };
  expect(quotePublishedLine(draft, { itemId: "latte", quantity: 1, branchId: "khobar" }).reason).toBe("not_published");
  expect(quotePublishedLine(draft, { itemId: "riyadh-latte", quantity: 1, branchId: "khobar" }).reason).toBe("branch_forbidden");
  const published = quotePublishedLine(draft, { itemId: "riyadh-latte", quantity: 1, branchId: "riyadh", daypart: "breakfast", portion: "small" });
  expect(published).toMatchObject({ ok: true, calories: 120, allergens: ["milk"], copied: false });
  expect(quotePublishedLine(draft, { itemId: "riyadh-latte", quantity: 1, branchId: "riyadh", daypart: "dinner" }).reason).toBe("daypart_unavailable");
});
