import React from "react";
import {render,screen,fireEvent,within} from "@testing-library/react";
import ManagerSalesTrend,{managerTrendRows} from "./ManagerSalesTrend";

test("calendar trend preserves missing dates, true zero and signed values without inventing revenue",()=>{
 const source=[{date:"2026-12-23",netSales:-12,covers:0},{date:"2026-12-25",netSales:0,covers:2},{date:"2026-12-26",netSales:100,covers:3}];
 expect(managerTrendRows(source,"2026-12-26",4)).toEqual([
  {date:"2026-12-23",netSales:-12,covers:0},{date:"2026-12-24",netSales:null,covers:null},
  {date:"2026-12-25",netSales:0,covers:2},{date:"2026-12-26",netSales:100,covers:3},
 ]);
 render(<ManagerSalesTrend series={source} endDate="2026-12-26" days={4}/>);
 expect(screen.getByRole("button",{name:"2026-12-24 · No verified data"})).toHaveClass("is-missing");
 expect(screen.getByRole("button",{name:"2026-12-25 · 0 SAR"})).not.toHaveClass("is-missing");
 expect(screen.getByRole("button",{name:"2026-12-23 · -12 SAR"})).not.toHaveClass("is-missing");
 expect(screen.getByText(/3\/4 dates with verified net sales/)).toBeInTheDocument();
 expect(screen.getByText("23 Dec")).toBeInTheDocument();
 expect(screen.getByText("26 Dec")).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText("Business date"),{target:{value:"2026-12-24"}});
 expect(within(screen.getByText("Ex-VAT net").parentElement).getByText("Unavailable")).toBeInTheDocument();
 fireEvent.change(screen.getByLabelText("Business date"),{target:{value:"2026-12-25"}});
 expect(within(screen.getByText("Ex-VAT net").parentElement).getByText("0.00 SAR")).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Covers",exact:true}));
 expect(screen.getByRole("button",{name:"Covers",exact:true})).toHaveAttribute("aria-pressed","true");
 expect(screen.getByRole("button",{name:"2026-12-23 · 0"})).not.toHaveClass("is-missing");
});
test("days without any verified values show unavailable copy, not fabricated chart points",()=>{
 render(<ManagerSalesTrend series={[]} endDate="2026-12-26" days={7}/>);
 expect(screen.getByText("No verified daily sales or covers for this period.")).toBeInTheDocument();
 expect(screen.queryByRole("group",{name:"Net sales by business date"})).not.toBeInTheDocument();
});
