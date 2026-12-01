import { createIngredientRegistry } from "./ingredientRegistry";

const FIRST = "11111111-1111-4111-8111-111111111111";
const SECOND = "22222222-2222-4222-8222-222222222222";

test("a typed identity can be registered once, and the same SKU stays a different ingredient", () => {
  const registry = createIngredientRegistry();
  const first = registry.propose({
    id: FIRST,
    family: "ingredient",
    recordType: "foodics_inventory_item",
    nativeFoodicsId: "native-1",
    sku: "sk-1",
    name: "Coffee",
    verified: true,
  });
  const duplicate = registry.propose({
    id: SECOND,
    family: "ingredient",
    recordType: "foodics_inventory_item",
    nativeFoodicsId: "native-1",
    sku: "sk-1",
    name: "Coffee beans",
    verified: true,
  });
  const sameSku = registry.propose({
    id: SECOND,
    family: "ingredient",
    recordType: "foodics_inventory_item",
    nativeFoodicsId: "native-2",
    sku: "sk-1",
    name: "Coffee",
    verified: true,
  });
  expect(first).toMatchObject({ status: "created", active: false, record: { humanCode: "NAC-I-0001", active: false } });
  expect(duplicate).toMatchObject({ status: "existing", record: { id: FIRST } });
  expect(sameSku.record.id).toBe(SECOND);
  expect(sameSku.record.humanCode).toBe("NAC-I-0002");
  expect(registry.records()).toHaveLength(2);
});

test("unverified, SKU-only, and name-only proposals stay unresolved", () => {
  const registry = createIngredientRegistry();
  expect(registry.propose({ sku: "sk-1", name: "Coffee", verified: true }).status).toBe("unresolved");
  expect(registry.propose({
    id: FIRST,
    family: "preparation",
    recordType: "foodics_preparation",
    nativeFoodicsId: "native-1",
    verified: false,
  }).status).toBe("unresolved");
  expect(registry.records()).toEqual([]);
});

test("issued codes are not recycled", () => {
  const registry = createIngredientRegistry([{
    id: FIRST,
    humanCode: "NAC-PR-0004",
    family: "preparation",
    recordType: "foodics_preparation",
    nativeFoodicsId: "old",
    active: true,
  }]);
  const next = registry.propose({
    id: SECOND,
    family: "preparation",
    recordType: "foodics_preparation",
    nativeFoodicsId: "new",
    verified: true,
  });
  expect(next.record.humanCode).toBe("NAC-PR-0005");
  expect(next.record.active).toBe(false);
  expect(registry.records().every((record) => record.active === false)).toBe(true);
});
