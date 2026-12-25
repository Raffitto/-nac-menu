import React,{useState} from "react";
import {render,screen,fireEvent} from "@testing-library/react";
import TrainingReviewPanel from "./TrainingReviewPanel";
import {toggleReviewSection} from "../../restaurant/unification/trainingReview";
function Harness(){
 const [reviewed,setReviewed]=useState({});
 const [show,setShow]=useState(true);
 return <><button onClick={()=>setShow(!show)}>Change view</button>{show&&<TrainingReviewPanel reviewed={reviewed} onToggle={key=>setReviewed(s=>toggleReviewSection(s,key))} onReset={()=>setReviewed({})}/>}</>;
}
test("source review survives navigation without becoming training certification",()=>{
 render(<Harness/>);
 fireEvent.click(screen.getByRole("checkbox",{name:/Induction and supervised practice/}));
 expect(screen.getByText(/1 of 58 reference sections/)).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText("Training module"),{target:{value:"hostess"}});
 expect(screen.getByText(/Arabic PDF registered/)).toBeInTheDocument();
 expect(screen.getByText(/AR · 20 pages/)).toBeInTheDocument();
 expect(screen.getByText(/do not silently substitute NAC OS as operational booking authority/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Change view"}));
 fireEvent.click(screen.getByRole("button",{name:"Change view"}));
 expect(screen.getByRole("checkbox",{name:/Induction and supervised practice/})).toBeChecked();
 expect(screen.getByText(/No staff result or sign-off recorded/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Reset local checklist"}));
 expect(screen.getByRole("checkbox",{name:/Induction and supervised practice/})).not.toBeChecked();
});
