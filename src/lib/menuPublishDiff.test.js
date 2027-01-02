import { diffMenuSnapshots, itemPublishBadge, summarizeDiffForPublish } from "./menuPublishDiff";
import { snapshotToGuestMenu } from "./menuPublishSnapshots";

function snap(items, sections = [], categories = []) {
  return {
    branch_id: "khobar",
    categories,
    sections,
    menu_items: items,
    item_addons: [],
    item_allergens: [],
  };
}

describe("menuPublishDiff", () => {
  const categories = [{ id: "cat-1", name_en: "Evening", slug: "evening-menu", active: true, sort_order: 1 }];
  const sections = [
    { id: "sec-sides", name_en: "Sides", category_id: "cat-1", active: true, sort_order: 1 },
    { id: "sec-mains", name_en: "Mains", category_id: "cat-1", active: true, sort_order: 2 },
  ];

  test("unchanged items produce no badge", () => {
    const item = {
      id: "a",
      name_en: "Halloumi",
      price: 48,
      section_id: "sec-mains",
      category_id: "cat-1",
      active: true,
      sort_order: 1,
    };
    const diff = diffMenuSnapshots(snap([item], sections, categories), snap([item], sections, categories));
    expect(diff.hasChanges).toBe(false);
    expect(itemPublishBadge("a", diff)).toBeNull();
  });

  test("verified baseline with 219 SAR display strings and 55 nonnumeric calories has no phantom changes", () => {
    const rows = Array.from({ length: 220 }, (_, i) => ({
      id: `fixture-${i}`, name_en: `Item ${i}`, section_id: "sec-mains",
      category_id: "cat-1", active: true, sort_order: i,
      price: i === 219 ? "59" : `${35 + (i % 25)} SAR`,
      calories: i < 55 ? "-" : String(100 + i),
    }));
    const diff = diffMenuSnapshots(snap(rows, sections, categories),
      snap(JSON.parse(JSON.stringify(rows)), sections, categories));
    expect(diff.hasChanges).toBe(false);
    expect(diff.reviewChanges).toHaveLength(0);
    expect(diff.counts.price).toBe(0);
  });

  test("equivalent SAR price representations compare equal, invalid and missing values remain distinct", () => {
    const row = { id: "p", name_en: "Fixture", price: "59 SAR", calories: "-",
      section_id: "sec-mains", category_id: "cat-1", active: true, sort_order: 0 };
    const diff = (before, after) => diffMenuSnapshots(snap([{ ...row, ...before }], sections, categories),
      snap([{ ...row, ...after }], sections, categories));
    expect(diff({}, { price: 59 }).hasChanges).toBe(false);
    expect(diff({}, { price: "SAR 59.00" }).hasChanges).toBe(false);
    expect(diff({ price: "quoted", calories: "varies" }, { price: "quoted", calories: "varies" }).hasChanges).toBe(false);
    expect(diff({ calories: "100" }, { calories: 100 }).hasChanges).toBe(false);
    expect(diff({ price: null }, { price: 0 }).counts.price).toBe(1);
    expect(diff({ price: null }, { price: "" }).counts.price).toBe(1);
    expect(diff({ price: null }, { price: "quoted" }).counts.price).toBe(1);
    expect(diff({}, { price: "59 USD" }).counts.price).toBe(1);
    expect(diff({}, { price: "SAR 59 SAR" }).counts.price).toBe(1);
    expect(diff({ price: "quoted" }, { price: "market" }).counts.price).toBe(1);
    expect(diff({ calories: "-" }, { calories: "120" }).reviewChanges[0].fieldChanges)
      .toContainEqual({ field: "calories", from: "-", to: 120 });
    const changed = diff({}, { price: "62 SAR", active: false });
    expect(changed.counts.price).toBe(1);
    expect(changed.reviewChanges[0].summaryLines).toContain("Price: 59 SAR → 62 SAR");
    expect(changed.reviewChanges[0].fieldChanges).toContainEqual({ field: "active", from: true, to: false });
  });

  test("price change and move are human-readable", () => {
    const live = snap(
      [
        {
          id: "prawn",
          name_en: "King Prawn Rendang",
          price: 95,
          section_id: "sec-sides",
          category_id: "cat-1",
          active: true,
          sort_order: 1,
        },
      ],
      sections,
      categories,
    );
    const draft = snap(
      [
        {
          id: "prawn",
          name_en: "King Prawn Rendang",
          price: 99,
          section_id: "sec-mains",
          category_id: "cat-1",
          active: true,
          sort_order: 1,
        },
      ],
      sections,
      categories,
    );
    const diff = diffMenuSnapshots(live, draft);
    expect(diff.hasChanges).toBe(true);
    expect(itemPublishBadge("prawn", diff)?.label).toBe("Changed");
    const entry = diff.changes.find((c) => c.id === "prawn");
    expect(entry.summaryLines.some((l) => l.includes("Price: 95 SAR → 99 SAR"))).toBe(true);
    expect(entry.summaryLines.some((l) => l.includes("Sides → Mains"))).toBe(true);
  });

  test("new item badge", () => {
    const live = snap([], sections, categories);
    const draft = snap(
      [
        {
          id: "new-1",
          name_en: "Seasonal Special",
          price: 40,
          section_id: "sec-mains",
          category_id: "cat-1",
          active: true,
          sort_order: 1,
        },
      ],
      sections,
      categories,
    );
    const diff = diffMenuSnapshots(live, draft);
    expect(itemPublishBadge("new-1", diff)).toEqual({ key: "new", label: "New" });
    expect(summarizeDiffForPublish(diff).headline).toContain("1 change");
  });

  test("visibility change counted as availability", () => {
    const liveItem = {
      id: "b",
      name_en: "Brownie",
      price: 42,
      section_id: "sec-mains",
      category_id: "cat-1",
      active: true,
      sort_order: 1,
    };
    const draftItem = { ...liveItem, active: false };
    const diff = diffMenuSnapshots(
      snap([liveItem], sections, categories),
      snap([draftItem], sections, categories),
    );
    expect(diff.counts.availability).toBe(1);
  });

  test("reorder-only batches collapse into semantic summary", () => {
    const mk = (id, order) => ({
      id,
      name_en: id,
      price: 10,
      section_id: "sec-mains",
      category_id: "cat-1",
      active: true,
      sort_order: order,
    });
    const live = snap([mk("a", 1), mk("b", 2), mk("c", 3), mk("d", 4)], sections, categories);
    const draft = snap([mk("a", 4), mk("b", 3), mk("c", 2), mk("d", 1)], sections, categories);
    const diff = diffMenuSnapshots(live, draft);
    expect(diff.changes.some((c) => c.kind === "reorder_summary")).toBe(true);
    expect(diff.reviewChanges).toHaveLength(4);
    expect(diff.reviewChanges.find(row => row.id === "a").summaryLines).toContain("Sort order: 1 → 4");
    expect(JSON.stringify(diff.changes)).not.toMatch(/sort_order 1 → 4/);
  });

  test("snapshot preview is read-only transform and respects filter", () => {
    const guest = snapshotToGuestMenu(
      snap(
        [
          {
            id: "hidden",
            name_en: "Hidden Dish",
            price: 10,
            section_id: "sec-mains",
            category_id: "cat-1",
            active: false,
            sort_order: 1,
          },
          {
            id: "visible",
            name_en: "Visible Dish",
            price: 12,
            section_id: "sec-mains",
            category_id: "cat-1",
            active: true,
            sort_order: 2,
          },
        ],
        sections,
        categories,
      ),
    );
    const items = guest.menuData["evening-menu"]?.[0]?.items || [];
    expect(items.map((i) => i.id)).toEqual(["visible"]);
  });
});
