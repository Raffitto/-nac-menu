/** Keep generated table QR markup from carrying script or external entities into the staff page. */

export function sanitizeQrSvg(svg) {
  const text = String(svg || "").trim();
  if (!text.startsWith("<svg") && !text.startsWith("<?xml")) return "";
  if (!text.includes("<svg")) return "";
  if (/<\s*script|foreignObject|<!ENTITY|javascript:|on[a-z]+\s*=/i.test(text)) return "";
  return text;
}
