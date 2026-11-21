import { sanitizeQrSvg } from "./qrMarkup";

test("a generated QR image is kept and script markup is dropped", () => {
  const qr = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><path d="M0 0h10v10z"/></svg>`;
  expect(sanitizeQrSvg(qr)).toBe(qr);
  expect(sanitizeQrSvg(`<svg><script>alert(1)</script></svg>`)).toBe("");
  expect(sanitizeQrSvg(`<svg onload="alert(1)"></svg>`)).toBe("");
  expect(sanitizeQrSvg("<div>not a qr</div>")).toBe("");
});