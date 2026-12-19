import { docxXmlToText, extractDocxText } from "./docxText";
import { documentLimitMessage } from "../../restaurant/security/documentBoundary";

test("docx text is extracted and entity declarations are refused", async () => {
  expect(docxXmlToText("<w:document><w:p><w:r><w:t>Hello</w:t></w:r></w:p><w:p><w:t>Kitchen</w:t></w:p></w:document>")).toBe("Hello\nKitchen");
  expect(() => docxXmlToText("<!DOCTYPE foo [<!ENTITY xxe SYSTEM \"file:///etc/passwd\">]><w:t>&xxe;</w:t>")).toThrow(/docx_entities_refused/);
  const loaded = await import("jszip");
  const JSZip = loaded.default || loaded;
  const zip = new JSZip();
  zip.file("word/document.xml", "<w:document><w:p><w:t>Latte</w:t></w:p></w:document>");
  const buffer = await zip.generateAsync({ type: "nodebuffer" });
  await expect(extractDocxText(buffer)).resolves.toBe("Latte");
  const huge = { byteLength: 21 * 1024 * 1024 };
  await expect(extractDocxText(huge)).rejects.toThrow(documentLimitMessage());
});
