import { useCallback, useEffect, useRef, useState } from "react";
import { applyMenuItemEdit, draftForItem, ITEM_EDIT_UNAVAILABLE, listMenuItemEditDrafts, stageMenuItemEdit } from "../../lib/menuItemEditDrafts";
import { withDeadline } from "../../lib/fetchDeadline";
const empty=key=>({key,drafts:[],available:false,loading:false,error:""});
export default function usePrivateMenuItemEdit({branch,accountScope,enabled}) {
 const key=JSON.stringify([branch,accountScope,enabled]);
 const scope=useRef(key);scope.current=key;
 const current=useRef(empty(key));
 const [state,setState]=useState(current.current);const [busy,setBusy]=useState(false);
 const req=useRef(0), lock=useRef(false), keys=useRef(new Map());
 const commit=useCallback(next=>{if(scope.current===key){current.current=next;setState(next);}},[key]);
 const refresh=useCallback(async()=>{
   if(!enabled||!branch){commit(empty(key));return null;}
   if(lock.current)return current.current.key===key?current.current.drafts:null;
   const n=++req.current;commit({...empty(key),loading:true});
   try { const drafts=await withDeadline(listMenuItemEditDrafts(branch),5000,ITEM_EDIT_UNAVAILABLE);
      if(n!==req.current||scope.current!==key)return null;
      commit({...empty(key),drafts,available:true});return drafts;
   } catch(error){if(n===req.current)commit({...empty(key),error:error.message});return null;}
 },[enabled,branch,key,commit]);
 useEffect(()=>{refresh();},[refresh]);
 const acquire=useCallback(()=>{if(!enabled||scope.current!==key||current.current.key!==key||!current.current.available)throw new Error(ITEM_EDIT_UNAVAILABLE);if(lock.current)throw new Error("Another private item edit is in progress.");lock.current=true;req.current++;setBusy(true);return current.current;},[enabled,key]);
 const release=useCallback(()=>{lock.current=false;setBusy(false);},[]);
 const stage=useCallback(async({itemId,changes,expected,expectedDraftId,scope:editScope="placement"})=>{
   const old=acquire();try {
     const prior=draftForItem(old.drafts,itemId);
     if((prior?.id||null)!==(expectedDraftId||null))throw new Error("Private item edit changed since the editor opened. Reload first.");
     if (!Object.keys(changes).length) {
       if(prior) {await applyMenuItemEdit("discard",branch,[prior.id],null);commit({...old,drafts:old.drafts.filter(row=>row.id!==prior.id)});}
       return {scopeStillCurrent:scope.current===key};
     }
     const row=await stageMenuItemEdit({branch,itemId,changes,expected,expectedDraftId,scope:editScope});
     commit({...old,drafts:[...old.drafts.filter(d=>d.id!==prior?.id),row]});
     return {scopeStillCurrent:scope.current===key,draft:row};
   } finally{release();}
 },[acquire,release,branch,commit,key]);
 const apply=useCallback(async(action,id)=>{
   const old=acquire();try{const draft=old.drafts.find(row=>row.id===id);if(!draft)throw new Error("Private item edit no longer available.");
     const op=JSON.stringify([key,id]);if(!keys.current.has(op))keys.current.set(op,globalThis.crypto?.randomUUID?.()||`${Date.now()}-${Math.random()}`);
     await applyMenuItemEdit(action,branch,[id],keys.current.get(op));commit({...old,drafts:old.drafts.filter(row=>row.id!==id)});
     return {scopeStillCurrent:scope.current===key,draft};
   }finally{release();}
 },[acquire,release,branch,commit,key]);
 return {...(state.key===key?state:empty(key)),busy,refresh,stage,apply};
}
