import React from "react";
import { render, cleanup } from "@testing-library/react";
import { getFullMenu } from "../lib/menuApi";
import { applyMenuOrdering } from "../lib/menuPresentation";
import { filterPublicMenuData } from "../lib/menuVisibility";
import ContextualMenuView from "./ContextualMenuView";

jest.mock("../lib/supabase", () => ({ supabase: { from: jest.fn() } }));
import { supabase } from "../lib/supabase";

const legacyRanks = ["Crushed Milk Chocolate Cookies", "Churros, Burnt Milk", "Speculoos French Toast", "Strawberry Pistachio Pavlova", "Ricotta Pancakes", "Affogato"];
const reverse = [...legacyRanks].reverse();
const inputNames = ["Untitled Brownie", ...reverse, "Unranked Cheesecake"];
const canonicalNames = [...inputNames];
const legacyNames = [...legacyRanks, "Untitled Brownie", "Unranked Cheesecake"];
const branch = "khobar";
const mkCategory = (slug, branch_id = branch) => ({id: branch_id+"-"+slug, slug, name_en: slug, active:true, branch_id, sort_order:0});
const mkSection = (slug, marker, branch_id=branch) => ({
  id: branch_id+"-"+slug+"-sec", category_id: branch_id+"-"+slug,
  name_en: slug+" list", name_ar: slug+" list", active:true, branch_id, sort_order:0,
  ...(marker===undefined?{}:{guest_order_mode:marker})
});
const mkItems = (slug, branch_id=branch) => [...inputNames, "Hidden test"].map((name_en,sort_order)=>({
  id: branch_id+"-"+slug+"-"+sort_order, section_id:branch_id+"-"+slug+"-sec", branch_id, name_en, name_ar:name_en,
  active:name_en!=="Hidden test", sold_out:name_en==="Affogato", price:"50 SAR", calories:100, sort_order
}));
const slugs = ["breakfast","daytime","evening","desserts","drinks"];
function installFixture(markers={}, extraBranch=false) {
  const categories=slugs.map(slug=>mkCategory(slug)), sections=slugs.map(slug=>mkSection(slug,markers[slug])), menu_items=slugs.flatMap(slug=>mkItems(slug));
  if(extraBranch){categories.push(mkCategory("desserts","hettin"));sections.push(mkSection("desserts","canonical","hettin"));menu_items.push(...mkItems("desserts","hettin"));}
  const tables={categories,sections,menu_items,add_ons:[],item_addons:[],allergens:[],item_allergens:[]};
  supabase.from.mockImplementation(table=>{
    let rows=[...tables[table]];
    const query={
      select(){return query;},
      eq(k,v){rows=rows.filter(r=>r[k]===v);return query;},
      order(k){rows.sort((a,b)=>(a[k]||0)-(b[k]||0));return query;},
      then(resolve){return Promise.resolve({data:rows,error:null}).then(resolve);}
    };
    return query;
  });
}
async function readGuest(markers={}, extraBranch=false) {
  installFixture(markers,extraBranch);
  const {data,error}=await getFullMenu({bypassCache:true,branchId:branch});
  expect(error).toBeNull();
  // Exactly App.js's guest data preparation, including visibility filtering.
  return {...data, menuData:filterPublicMenuData(applyMenuOrdering(data.menuData))};
}
function renderedOrder(data, host, tab) {
  const view=render(<ContextualMenuView categoryIds={[host]} isManualMode={false} categories={data.categories}
    menuData={data.menuData} activeCategory={host} activeMenuTab={tab} isArabic={false} lang="en"
    search="" isAllowed={()=>true} setActiveCategory={()=>{}} setActiveMenuTab={()=>{}} setActiveSection={()=>{}} onOpenItem={()=>{}}/>);
  const result=Array.from(view.container.querySelectorAll(".menu-card-name")).map(el=>el.textContent);
  const sold=Array.from(view.container.querySelectorAll(".menu-card-sold-out .menu-card-name")).map(el=>el.textContent);
  cleanup();
  return {result,sold};
}
beforeEach(()=>{jest.clearAllMocks();localStorage.clear();});
test("absent, default, null and unknown section mode preserve exact locked payload and ranking in every guest section",async()=>{
  const oldSchema=await readGuest();
  const modes=await readGuest({breakfast:"legacy",daytime:null,evening:"unexpected",desserts:"legacy",drinks:"legacy"},true);
  expect(JSON.stringify(modes)).toBe(JSON.stringify(oldSchema));
  for(const slug of slugs)expect(modes.menuData[slug][0].items.map(it=>it.en)).toEqual(legacyNames);
  expect(renderedOrder(modes,"evening","desserts")).toEqual({result:legacyNames,sold:["Affogato"]});
  expect(renderedOrder(modes,"daytime","desserts")).toEqual({result:legacyNames,sold:["Affogato"]});
  expect(renderedOrder(modes,"breakfast","breakfast")).toEqual({result:legacyNames,sold:["Affogato"]});
});
test("canonical marker affects only exact shared Dessert section, including both guest hosts, not Breakfast or other branch",async()=>{
  const data=await readGuest({desserts:"canonical"},true);
  expect(data.menuData.desserts[0].guestOrderMode).toBe("canonical");
  expect(renderedOrder(data,"evening","desserts")).toEqual({result:canonicalNames,sold:["Affogato"]});
  expect(renderedOrder(data,"daytime","desserts")).toEqual({result:canonicalNames,sold:["Affogato"]});
  expect(renderedOrder(data,"breakfast","breakfast")).toEqual({result:legacyNames,sold:["Affogato"]});
  expect(renderedOrder(data,"evening","evening")).toEqual({result:legacyNames,sold:["Affogato"]});
});
test("explicitly published separate Breakfast order does not alter canonical shared Desserts",async()=>{
  const data=await readGuest({breakfast:"canonical"});
  expect(renderedOrder(data,"breakfast","breakfast")).toEqual({result:canonicalNames,sold:["Affogato"]});
  expect(renderedOrder(data,"evening","desserts")).toEqual({result:legacyNames,sold:["Affogato"]});
});
