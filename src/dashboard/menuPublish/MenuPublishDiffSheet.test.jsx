import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import MenuPublishDiffSheet from "./MenuPublishDiffSheet";
test("review selection cannot publish or discard any changes",()=>{
 const onConfirmPublish=jest.fn();
 const diff={hasChanges:true,counts:{total:2},risk:{},changes:[{id:"a",title:"Brownie",category:"reorder",summaryLines:["Sort order: 3 → 1"]},{id:"b",title:"Cookie",category:"price",summaryLines:["Price: 40 → 50"]}]};
 render(<MenuPublishDiffSheet open diff={diff} onConfirmPublish={onConfirmPublish} onClose={()=>{}}/>);
 fireEvent.change(screen.getByLabelText("Find an item or change"),{target:{value:"brownie"}});
 expect(screen.queryByText("Cookie")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("checkbox"));
 expect(screen.getByText(/1 selected for review/)).toBeInTheDocument();
 expect(screen.getByTestId("confirm-publish-changes")).toBeDisabled();
 fireEvent.click(screen.getByTestId("confirm-publish-changes"));
 expect(onConfirmPublish).not.toHaveBeenCalled();
 fireEvent.click(screen.getByText("Clear review selection"));
 expect(screen.getByText(/0 selected for review/)).toBeInTheDocument();
});
