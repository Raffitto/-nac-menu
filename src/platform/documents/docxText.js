import { documentLimitMessage, documentTooLarge } from "../../restaurant/security/documentBoundary";

const MAX_XML_CHARS = 5_000_000;
const MAX_TEXT_NODES = 100_000;
const MAX_ZIP_ENTRIES = 200;

function decodeXmlText(value) {
  return String(value || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&");
}

export function docxXmlToText(xml) {
  const source = String(xml || "");
  if (source.length > MAX_XML_CHARS) throw new Error(documentLimitMessage());
  if (/<!DOCTYPE|<!ENTITY/i.test(source)) throw new Error("docx_entities_refused");
  const paragraphs = source.split(/<\/w:p>/i);
  const lines = [];
  let nodes = 0;
  paragraphs.forEach((paragraph) => {
    const parts = [];
    const pattern = /<w:t[^>]*>([^<]*)<\/w:t>/gi;
    let match = pattern.exec(paragraph);
    while (match) {
      nodes += 1;
      if (nodes > MAX_TEXT_NODES) throw new Error("document_too_complex");
      parts.push(decodeXmlText(match[1]));
      match = pattern.exec(paragraph);
    }
    if (parts.length) lines.push(parts.join(""));
  });
  return lines.join("\n").trim();
}

export async function extractDocxText(buffer) {
  const bytes = buffer?.byteLength ?? buffer?.length ?? 0;
  if (documentTooLarge(bytes)) throw new Error(documentLimitMessage());
  const loaded = await import("jszip");
  const JSZip = loaded.default || loaded;
  const zip = await JSZip.loadAsync(buffer);
  const names = Object.keys(zip.files || {});
  if (names.length > MAX_ZIP_ENTRIES) throw new Error("document_too_complex");
  const document = zip.file("word/document.xml");
  if (!document) throw new Error("docx_missing_document");
  const xml = await document.async("string");
  return docxXmlToText(xml);
}
