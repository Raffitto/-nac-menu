import React from "react";
import {fireEvent,render,screen} from "@testing-library/react";
import LinkedDessertContext,{resolveSharedDesserts} from "./LinkedDessertContext";
const rows=[['e','evening','Evening'],['d','daytime','Daytime'],['b','breakfast','Breakfast'],['s','desserts','Desserts']].map(([id,slug,name_en])=>({id,slug,name_en,branch_id:'khobar',active:true}));
test("Evening and Daytime point to the one canonical dessert category, Breakfast stays independent",()=>{
 expect(resolveSharedDesserts(rows,rows[0],null,'khobar').source.id).toBe('s');
 expect(resolveSharedDesserts(rows,rows[1],null,'khobar').source.id).toBe('s');
 expect(resolveSharedDesserts(rows,rows[2],null,'khobar')).toBeNull();
 expect(resolveSharedDesserts(rows,rows[0],null,'riyadh')).toBeNull();
 expect(resolveSharedDesserts(rows.filter(r=>r.id!=='s'),rows[0],null,'khobar')).toBeNull();
});
test("linked context moves to actual source category and back without creating any placement",()=>{
 const onSelect=jest.fn();
 const {rerender}=render(<LinkedDessertContext context={resolveSharedDesserts(rows,rows[0],null,'khobar')} onSelect={onSelect}/>);
 fireEvent.click(screen.getByRole('button',{name:'Shared Desserts'}));
 expect(onSelect).toHaveBeenCalledWith('s',{dessertHostId:'e'});
 rerender(<LinkedDessertContext context={resolveSharedDesserts(rows,rows[3],'e','khobar')} onSelect={onSelect}/>);
 expect(screen.getByRole('button',{name:'Shared Desserts'})).toHaveAttribute('aria-pressed','true');
 expect(screen.getByText(/Breakfast placements remain separate/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole('button',{name:'Evening items'}));expect(onSelect).toHaveBeenLastCalledWith('e');
});
