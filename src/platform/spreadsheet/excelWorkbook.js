import { spreadsheetText } from "./cellSafety";

function excelCell(value) {
  if (value && typeof value === "object" && typeof value.__trustedFormula === "string") {
    return { formula: value.__trustedFormula };
  }
  return spreadsheetText(value);
}

function aoaFromObjects(rows) {
  if (!rows?.length) return [["Not enough data for this section yet."]];
  const headers = Object.keys(rows[0]);
  return [headers, ...rows.map((row) => headers.map((key) => row[key]))];
}

export async function buildXlsxBuffer(sheets) {
  const loaded = await import("exceljs");
  const ExcelJS = loaded.default || loaded;
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "NAC Hospitality OS";
  for (const sheet of sheets || []) {
    const name = String(sheet.name || "Sheet").replace(/[\\/?*[\]:]/g, " ").slice(0, 31) || "Sheet";
    const worksheet = workbook.addWorksheet(name);
    const rows = sheet.aoa || aoaFromObjects(sheet.rows);
    rows.forEach((row) => {
      worksheet.addRow((row || []).map(excelCell));
    });
    // Optional, opt-in layout for report snapshots. Legacy exports unchanged.
    if (sheet.layout) {
      const { headerRow, widths } = sheet.layout;
      widths.forEach((width,index)=>{ worksheet.getColumn(index+1).width=width; });
      worksheet.views=[{state:"frozen",ySplit:headerRow}];
      worksheet.pageSetup={orientation:"landscape",paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0,printTitlesRow:"1:"+headerRow};
      worksheet.getRow(1).font={bold:true,size:14};
      worksheet.getRow(2).height=42;
      worksheet.getCell("A2").alignment={wrapText:true,vertical:"top"};
      worksheet.mergeCells(2,1,2,Math.min(5,widths.length)); // move context to separate lines instead of clipping
      worksheet.getCell("A2").value=spreadsheetText((rows[1]||[]).slice(0,5).join(" · "));
      worksheet.getRow(headerRow).height=32;
      worksheet.getRow(headerRow).eachCell(cell=>{
        cell.font={bold:true,color:{argb:"FFFFFFFF"}};
        cell.fill={type:"pattern",pattern:"solid",fgColor:{argb:"FF31594B"}};
        cell.alignment={wrapText:true,vertical:"middle"};
      });
      for(let row=headerRow+1;row<=worksheet.rowCount;row++){
        worksheet.getRow(row).height=34;
        worksheet.getRow(row).alignment={wrapText:true,vertical:"top"};
      }
    }
  }
  return workbook.xlsx.writeBuffer();
}

export function downloadXlsxBuffer(buffer, filename) {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return;
  const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
