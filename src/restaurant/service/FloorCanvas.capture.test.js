import { capturePointer } from "./FloorCanvas";

test("a lost pointer does not throw out of a floor drag", () => {
  const target = {
    setPointerCapture() {
      const error = new Error("No active pointer");
      error.name = "NotFoundError";
      throw error;
    },
  };
  expect(() => capturePointer(target, 1)).not.toThrow();
  expect(() => capturePointer(null, 1)).not.toThrow();
});
