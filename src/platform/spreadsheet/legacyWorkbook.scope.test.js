import { writeFile, book_new } from "./legacyWorkbook";
import { buildXlsxBuffer, downloadXlsxBuffer } from "./excelWorkbook";
jest.mock("./excelWorkbook",()=>({buildXlsxBuffer:jest.fn(),downloadXlsxBuffer:jest.fn()}));
test("XLSX download checks generation after asynchronous encoding",async()=>{
  let resolve;
  buildXlsxBuffer.mockReturnValueOnce(new Promise(r=>{resolve=r;}));
  let current=true;
  const result=writeFile(book_new(),"fixture.xlsx",()=>current);
  current=false;
  const bytes=new Uint8Array([1,2]);
  resolve(bytes);
  expect(await result).toBe(bytes);
  expect(downloadXlsxBuffer).not.toHaveBeenCalled();
  buildXlsxBuffer.mockResolvedValueOnce(bytes);
  await writeFile(book_new(),"fixture.xlsx");
  expect(downloadXlsxBuffer).toHaveBeenCalledWith(bytes,"fixture.xlsx");
});
