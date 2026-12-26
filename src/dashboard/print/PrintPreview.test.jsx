import React from "react";
import {render,screen,fireEvent,within} from "@testing-library/react";
import PrintPreview from "./PrintPreview";
test("real preview section selection and native print call, clear body state on close",()=>{
 const print=jest.spyOn(window,"print").mockImplementation(()=>{});
 const job={title:"Test job",context:"Khobar",notice:"Synthetic",sections:[
 {id:"first",title:"Bill",paragraphs:["339.30 SAR"]},
 {id:"second",title:"Inventory",columns:["Ingredient"],rows:[["Demo olives"]]}]};
 const close=jest.fn();
 const {unmount}=render(<><p>Other screen data</p><PrintPreview job={job} onClose={close}/></>);
 expect(document.body.classList.contains("nac-print-preview-open")).toBe(true);
 expect(screen.getByRole("dialog")).not.toHaveTextContent("Other screen data");
 expect(screen.getByText("339.30 SAR")).toBeInTheDocument();
 fireEvent.click(screen.getByRole("checkbox",{name:"Bill"}));
 expect(screen.queryByText("339.30 SAR")).not.toBeInTheDocument();
 expect(screen.getByText("Demo olives")).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Print / Save PDF"}));
 expect(print).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole("checkbox",{name:"Inventory"}));
 expect(screen.getByRole("button",{name:"Print / Save PDF"})).toBeDisabled();
 fireEvent.keyDown(screen.getByRole("dialog"),{key:"Escape"});
 expect(close).toHaveBeenCalledTimes(1);
 unmount();expect(document.body.classList.contains("nac-print-preview-open")).toBe(false);
 print.mockRestore();
});
