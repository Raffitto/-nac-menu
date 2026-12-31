import fs from "fs";
import path from "path";

const invoiceCss = fs.readFileSync(path.join(__dirname, "invoice-intake.css"), "utf8");
const foodBibleCss = fs.readFileSync(path.join(__dirname, "../dashboard/styles/food-bible-os.css"), "utf8");

function channel(value) {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex) {
  const raw = hex.replace("#", "");
  const r = channel(parseInt(raw.slice(0, 2), 16));
  const g = channel(parseInt(raw.slice(2, 4), 16));
  const b = channel(parseInt(raw.slice(4, 6), 16));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function lightBlock(css, selector) {
  const start = css.indexOf(selector);
  expect(start).toBeGreaterThan(-1);
  return css.slice(start, start + 280);
}

describe("Invoice and Food Bible light-mode contrast", () => {
  test("ghost buttons keep light text in dark mode and dark ink in light mode", () => {
    expect(invoiceCss).toMatch(/\.inv-button\s*\{[^}]*color:\s*#fff/);
    expect(invoiceCss).toContain('.admin-shell[data-theme="light"] .inv-button--ghost');
    const lightGhost = lightBlock(invoiceCss, '.admin-shell[data-theme="light"] .inv-button--ghost');
    expect(lightGhost).toMatch(/color:\s*#1a282c/);
    expect(contrast("#1a282c", "#f9f9f7")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#ffffff", "#1b2a2e")).toBeGreaterThanOrEqual(4.5);
  });

  test("Food Bible light mode muted labels meet 4.5:1 and dark muted stays unchanged", () => {
    expect(invoiceCss).toMatch(/:root\s*\{[^}]*--inv-muted:\s*#93a1a3/);
    expect(invoiceCss).toContain('.admin-shell[data-theme="light"] .nacos-food-bible');
    expect(invoiceCss).toMatch(/\.admin-shell\[data-theme="light"\] \.nacos-food-bible[\s\S]*--inv-muted:\s*#3d5258/);
    expect(foodBibleCss).toContain('.admin-shell[data-theme="light"] .nacos-food-bible-branch');
    expect(foodBibleCss).toMatch(/\.admin-shell\[data-theme="light"\] \.nacos-food-bible-branch[\s\S]*color:\s*#3d5258/);
    expect(contrast("#3d5258", "#f9f9f7")).toBeGreaterThanOrEqual(4.5);
    expect(contrast("#93a1a3", "#1b2a2e")).toBeGreaterThanOrEqual(4.5);
  });
});
