import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import PrivateMenuOrderDraftPanel from "./PrivateMenuOrderDraftPanel";
const draft=(id,section)=>({id,branch_id:"khobar",section_id:section,base_order:[section+"1",section+"2"],base_display_order:[section+"1",section+"2"],base_guest_order_mode:"legacy",desired_order:[section+"2",section+"1"]});
const drafts=[draft("a","desserts"),draft("b","mains")];
const snapshot={sections:[{id:"desserts",name_en:"Desserts",guest_order_mode:"legacy"},{id:"mains",name_en:"Mains",guest_order_mode:"legacy"}],menu_items:[{id:"desserts1",section_id:"desserts",name_en:"Cookie",sort_order:1},{id:"desserts2",section_id:"desserts",name_en:"Brownie",sort_order:2},{id:"mains1",section_id:"mains",name_en:"Steak",sort_order:1},{id:"mains2",section_id:"mains",name_en:"Chicken",sort_order:2}]};
test("private order selection sends exactly selected section draft, no historical rows",()=>{
 const onAction=jest.fn();
 render(<PrivateMenuOrderDraftPanel drafts={drafts} available snapshot={snapshot} onAction={onAction}/>);
 expect(screen.getByText("Brownie: position 2 → 1")).toBeInTheDocument();
 expect(screen.getByTestId("publish-private-order-drafts")).toBeDisabled();
 fireEvent.click(screen.getByLabelText("Select order draft for Desserts"));
 fireEvent.click(screen.getByTestId("publish-private-order-drafts"));
 expect(onAction).toHaveBeenCalledWith("publish",["a"]);
});
test("stale base prevents publish, but discard requires deliberate confirmation and only selected draft id",()=>{
 const onAction=jest.fn();
 render(<PrivateMenuOrderDraftPanel drafts={drafts} available snapshot={{...snapshot,menu_items:snapshot.menu_items.filter(item=>item.id!=="desserts2")}} onAction={onAction}/>);
 fireEvent.click(screen.getByLabelText("Select order draft for Desserts"));
 expect(screen.getByTestId("publish-private-order-drafts")).toBeDisabled();
 expect(screen.getByText(/Publish blocked/)).toBeInTheDocument();
 fireEvent.click(screen.getByText("Discard selected drafts"));
 expect(onAction).not.toHaveBeenCalled();
 fireEvent.click(screen.getByText("Confirm discard"));
 expect(onAction).toHaveBeenCalledWith("discard",["a"]);
});
test("unavailable capability cannot expose any publish or discard action",()=>{
 render(<PrivateMenuOrderDraftPanel drafts={drafts} available={false} snapshot={snapshot} onAction={jest.fn()}/>);
 expect(screen.queryByTestId("publish-private-order-drafts")).not.toBeInTheDocument();
 expect(screen.queryByText("Discard selected drafts")).not.toBeInTheDocument();
 expect(screen.getByText(/Reordering is disabled/)).toBeInTheDocument();
});
