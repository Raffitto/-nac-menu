import {
  CATEGORY_SELECTOR_ORDER,
  applyMenuOrdering,
  orderCategoriesForSelector,
} from "./menuPresentation";

describe("orderCategoriesForSelector", () => {
  const categories = [
    { id: "brunch", en: "Brunch" },
    { id: "daytime", en: "Daytime" },
    { id: "breakfast", en: "Breakfast" },
    { id: "evening", en: "Evening" },
    { id: "desserts", en: "Desserts" },
    { id: "drinks", en: "Drinks" },
  ];

  test("uses canonical selector order", () => {
    const ordered = orderCategoriesForSelector(categories);
    expect(ordered.map((c) => c.id)).toEqual(CATEGORY_SELECTOR_ORDER);
  });

  test("omits missing categories without shifting positions of others", () => {
    const partial = categories.filter((c) => c.id !== "brunch");
    const ordered = orderCategoriesForSelector(partial);
    expect(ordered.map((c) => c.id)).toEqual(
      CATEGORY_SELECTOR_ORDER.filter((id) => id !== "brunch"),
    );
  });
});


describe("explicit section guest order mode",()=>{
 const cookie={en:"Crushed Milk Chocolate Cookies",price:"45",active:true};
 const brownie={en:"Brownie",price:"59",active:true};
 const rawItems=[brownie,cookie];
 test("absent, legacy, or unknown mode retains exact legacy guest order",()=>{
  const absent={title:{en:"Desserts"},items:rawItems};
  for(const guestOrderMode of [undefined,"legacy","unknown"]){
   const input={desserts:[{...absent,guestOrderMode}]};
   expect(applyMenuOrdering(input).desserts[0].items).toEqual([cookie,brownie]);
   expect(input.desserts[0].items).toEqual(rawItems);
  }
 });
 test("canonical marker changes only the selected section's presentation, preserving other menus and item data",()=>{
  const selected={title:{en:"Desserts"},guestOrderMode:"canonical",items:rawItems};
  const untouched={title:{en:"Evening"},guestOrderMode:"legacy",items:rawItems};
  const input={desserts:[selected],evening:[untouched]};
  const output=applyMenuOrdering(input);
  expect(output.desserts[0]).toBe(selected);
  expect(output.evening[0].items).toEqual([cookie,brownie]);
  expect(output.desserts[0].items[0].price).toBe("59");
  expect(rawItems).toEqual([brownie,cookie]);
 });
});
