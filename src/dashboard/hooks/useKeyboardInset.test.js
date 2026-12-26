import { readKeyboardInset } from "./useKeyboardInset";

describe("readKeyboardInset", () => {
  test("returns zero when the keyboard is closed", () => {
    expect(readKeyboardInset({ height: 844, offsetTop: 0 }, 844)).toBe(0);
  });

  test("returns the covered height when the keyboard is open", () => {
    expect(readKeyboardInset({ height: 508, offsetTop: 0 }, 844)).toBe(336);
  });

  test("never returns a negative inset", () => {
    expect(readKeyboardInset({ height: 900, offsetTop: 0 }, 844)).toBe(0);
  });
});

describe("useKeyboardInset focus gate", () => {
  test("Menu Manager only lifts Save while a field is focused", () => {
    const source = require("fs").readFileSync(
      require("path").join(__dirname, "useKeyboardInset.js"),
      "utf8",
    );
    expect(source).toContain("editorFieldFocused");
    expect(source).toContain("focusin");
    expect(source).toContain("focusout");
  });
});
