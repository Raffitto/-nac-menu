import { prepareItemEdit, unsupportedItemEditorChanges, stageMenuItemEdit, applyMenuItemEdit, verifyItemEditRows } from "./menuItemEditDrafts";
const row=(id,price="40")=>({id,name_en:"Brownie",name_ar:"",desc_en:null,desc_ar:null,price,calories:null,vegetarian:null,vegan:false,featured:false,new_item:false});
const rows=[row("a"),row("b","41")];
const changed={...rows[0],price:"55"};
const draft={id:"d",branch_id:"khobar",item_id:"a",scope:"linked",placement_ids:["a","b"],changes:{price:"55"},base_values:{a:{price:"40"},b:{price:"41"}}};
test("stage field only with exact per-placement original canonical values including divergent/null",()=>{
 expect(prepareItemEdit({rows,itemId:"a",opened:rows[0],current:changed})).toEqual({changes:{price:"55"},expected:{a:{price:"40"}},unchanged:false});
 expect(prepareItemEdit({rows,itemId:"a",opened:rows[0],current:changed,scope:"linked"})).toEqual({changes:{price:"55"},expected:{a:{price:"40"},b:{price:"41"}},unchanged:false});
 expect(prepareItemEdit({rows,itemId:"a",opened:rows[0],current:{...rows[0],vegetarian:true},scope:"linked"}).expected).toEqual({a:{vegetarian:null},b:{vegetarian:null}});
});
test("editing existing private draft merges only new field and can revert to canonical",()=>{
 const opened={...rows[0],...draft.changes};
 expect(prepareItemEdit({rows,itemId:"a",opened,current:{...opened,desc_en:"Rich chocolate"},existing:draft,scope:"linked"}).changes).toEqual({price:"55",desc_en:"Rich chocolate"});
 expect(prepareItemEdit({rows,itemId:"a",opened,current:rows[0],existing:draft,scope:"linked"}).changes).toEqual({});
 expect(()=>prepareItemEdit({rows:[row("a","44"),rows[1]],itemId:"a",opened,current:changed,existing:draft,scope:"linked"})).toThrow(/stale/);
});
test("unsupported form changes cannot sneak into private field patch",()=>{
 const baseline=JSON.stringify({editingItem:{price:"40",image:"a",sold_out:false},itemAllergenIds:[],hasImageFile:false});
 expect(unsupportedItemEditorChanges(baseline,JSON.stringify({editingItem:{price:"55",image:"a",sold_out:false},itemAllergenIds:[],hasImageFile:false}))).toBe(false);
 expect(unsupportedItemEditorChanges(baseline,JSON.stringify({editingItem:{price:"55",image:"b",sold_out:false},itemAllergenIds:[],hasImageFile:false}))).toBe(true);
 expect(unsupportedItemEditorChanges(baseline,JSON.stringify({editingItem:{price:"55",image:"a",sold_out:true},itemAllergenIds:[],hasImageFile:false}))).toBe(true);
});
test("exact selected RPC args, no field or canonical fallback",async()=>{
 const api={rpc:jest.fn().mockResolvedValueOnce({data:draft}).mockResolvedValueOnce({data:{ok:true,branch_id:"khobar",draft_ids:["d"],receipt_id:"r"}})};
 await stageMenuItemEdit({branch:"khobar",itemId:"a",changes:draft.changes,expected:draft.base_values,scope:"linked"},api);
 await applyMenuItemEdit("publish","khobar",["d"],"key",api);
 expect(api.rpc.mock.calls).toEqual([["stage_menu_item_edit",{p_branch:"khobar",p_item_id:"a",p_changes:{price:"55"},p_expected_values:draft.base_values,p_expected_draft_id:null,p_scope:"linked"}],["publish_menu_item_edit_drafts",{p_branch:"khobar",p_draft_ids:["d"],p_idempotency_key:"key"}]]);
 expect(verifyItemEditRows(rows.map(item=>({...item,price:"55"})),draft)).toBe(true);
 expect(verifyItemEditRows(rows,draft)).toBe(false);
 const single={...draft,scope:"placement",placement_ids:["a"],base_values:{a:{price:"40"}}};
 expect(verifyItemEditRows([{...rows[0],price:"55"},rows[1]],single)).toBe(true);
 await expect(stageMenuItemEdit({branch:"khobar",itemId:"a",changes:draft.changes,expected:draft.base_values},api)).rejects.toThrow(/scoped base values/);
});
