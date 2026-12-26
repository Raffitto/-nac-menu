import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDraftVersionStore } from "./draftVersionStore";

const dir = mkdtempSync(join(tmpdir(), "nac-drafts-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("persists drafts without approving or enabling consumption", () => {
  const store = createDraftVersionStore(join(dir, "drafts.json"));
  const created = store.create({
    recipe: {
      reviewable: true,
      recipeIdentity: "foodics_product:aff",
      productIdentity: "foodics_product:aff",
      productName: "Affogato",
      lines: [{
        observationKey: "l1",
        ingredientIdentity: "foodics_inventory_item:ice",
        quantity: 1,
        unit: "Pc",
        unitStatus: "DERIVABLE",
        conversionStatus: "DERIVABLE",
        mappingStatus: "unresolved",
      }],
    },
    mappings: {
      "foodics_inventory_item:ice": { nacIngredientId: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", humanCode: "NAC-I-0001" },
    },
    actor: { role: "branch_manager", email: "gm@nac.test", branchIds: ["khobar"] },
    effectiveFrom: "2026-12-02",
  });
  expect(created.ok).toBe(true);
  expect(created.draft.active).toBe(false);
  expect(created.draft.approved).toBe(false);
  expect(created.draft.consumptionEligible).toBe(false);
  expect(store.list().drafts).toHaveLength(1);
});
