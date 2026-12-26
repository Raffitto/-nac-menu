import React,{useState} from "react";
import {render,screen,fireEvent,within} from "@testing-library/react";
import DemoEvidencePanel from "./DemoEvidencePanel";
import {advanceDemo,createDemoRun} from "../../restaurant/unification/demoEvidence";
function Harness(){
 const [run,setRun]=useState(createDemoRun);
 const [view,setView]=useState("food-bible");
 return <><button onClick={()=>setView("inventory")}>Inventory view</button><button onClick={()=>setView("reports")}>Reports view</button>
 <DemoEvidencePanel run={run} view={view} onAction={action=>setRun(r=>advanceDemo(r,action))} onNewRun={()=>setRun(createDemoRun("nac-demo-next"))}/></>;
}
test("one rehearsal follows the demo across views with no duplicated consumption",()=>{
 render(<Harness/>);
 expect(screen.getByText(/Approved for this synthetic fixture only/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Accept demo order"}));
 fireEvent.click(screen.getByRole("button",{name:"Apply 10% test discount"}));
 expect(screen.getByText("339.30 SAR")).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Inventory view"}));
 expect(screen.getByText("0.8 kg")).toBeInTheDocument();
 expect(screen.getByText("0.96 kg")).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Replay acceptance"}));
 expect(screen.getByText(/already consumed/)).toBeInTheDocument();
 expect(screen.getByText("0.8 kg")).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Reports view"}));
 expect(screen.getByText("339.30 SAR")).toBeInTheDocument();
 expect(screen.getByText("2.80 SAR")).toBeInTheDocument();
 expect(screen.getByText(/Revenue not recognized/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"New rehearsal"}));
 expect(screen.getByText("377.00 SAR")).toBeInTheDocument();
});

test("departmental form updates projected balance and simulated count across navigation",()=>{
 render(<Harness/>);
 fireEvent.click(screen.getByRole("button",{name:"Accept demo order"}));
 fireEvent.click(screen.getByRole("button",{name:"Reports view"}));
 const panel=screen.getByRole("region",{name:"Stock and departmental reconciliation"});
 fireEvent.change(within(panel).getByLabelText("Item"),{target:{value:createDemoRun().recipe.lines[0].ingredientId}});
 fireEvent.change(within(panel).getByLabelText("Quantity"),{target:{value:"50"}});
 fireEvent.change(within(panel).getByLabelText("Unit"),{target:{value:"gram"}});
 fireEvent.change(within(panel).getByLabelText("Waste reason"),{target:{value:"Demo waste"}});
 fireEvent.change(within(panel).getByLabelText("Source row / reference"),{target:{value:"BOH-01"}});
 fireEvent.click(within(panel).getByRole("button",{name:"Record synthetic entry"}));
 expect(screen.getByRole("status")).toHaveTextContent("synthetic entry recorded");
 fireEvent.click(within(panel).getByRole("button",{name:"Record synthetic entry"}));
 expect(screen.getByRole("status")).toHaveTextContent("already recorded");
 fireEvent.click(screen.getByRole("button",{name:"Inventory view"}));
 expect(screen.getByText("0.75 kg")).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText("Count item"),{target:{value:createDemoRun().recipe.lines[0].ingredientId}});
 fireEvent.change(screen.getByLabelText(/Simulated count kilogram/),{target:{value:"0.7"}});
 fireEvent.click(screen.getByRole("button",{name:"Record simulated count"}));
 expect(screen.getByText("-0.05 kg")).toBeInTheDocument();
});

test("weekly report picker previews only selected report and can navigate empty weeks",()=>{
 render(<Harness/>);
 fireEvent.click(screen.getByRole("button",{name:"Reports view"}));
 fireEvent.click(screen.getByRole("button",{name:"Record synthetic waste, transfer and staff meal"}));
 const weekly=screen.getByRole("region",{name:"Weekly departmental reports"});
 fireEvent.change(within(weekly).getByLabelText("Report"),{target:{value:"transfer"}});
 expect(within(weekly).getByText(/2 recorded entries/)).toBeInTheDocument();
 fireEvent.click(within(weekly).getByRole("button",{name:"Print weekly report"}));
 const dialog=screen.getByRole("dialog");
 expect(dialog).toHaveTextContent("MARLON TRANSFER");
 expect(dialog).toHaveTextContent("Synthetic receiving location");
 expect(dialog).not.toHaveTextContent("Demo olives");
 fireEvent.click(within(dialog).getByRole("button",{name:"Close"}));
 fireEvent.click(within(weekly).getByRole("button",{name:"Next week"}));
 expect(within(weekly).getByText(/0 recorded entries/)).toBeInTheDocument();
 fireEvent.click(within(weekly).getByRole("button",{name:"Rehearsal week"}));
 expect(within(weekly).getByText(/2 recorded entries/)).toBeInTheDocument();
});
