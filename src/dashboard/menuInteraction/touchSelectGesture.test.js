import {
  classifyTouchRelease,
  isVerticalScrollIntent,
  pointerMovedBeyond,
  shouldFireLongPress,
  touchMovedOrScrolled,
  TOUCH_SELECT_HOLD_MS,
} from "./touchSelectGesture";

describe("Menu Manager touch select gesture", () => {
  test("a still tap opens and does not select", () => {
    expect(classifyTouchRelease({ moved: false, cancelled: false, longPressFired: false })).toBe("open");
  });

  test("moving or canceling a press does not open or select", () => {
    expect(classifyTouchRelease({ moved: true, cancelled: false, longPressFired: false })).toBe("none");
    expect(classifyTouchRelease({ moved: false, cancelled: true, longPressFired: false })).toBe("none");
  });

  test("a completed long-press does not also open on release", () => {
    expect(classifyTouchRelease({ moved: false, cancelled: false, longPressFired: true })).toBe("none");
  });

  test("long-press selects only after a deliberate hold with no movement", () => {
    expect(shouldFireLongPress({ elapsedMs: TOUCH_SELECT_HOLD_MS, moved: false, cancelled: false })).toBe(true);
    expect(shouldFireLongPress({ elapsedMs: TOUCH_SELECT_HOLD_MS - 1, moved: false, cancelled: false })).toBe(false);
    expect(shouldFireLongPress({ elapsedMs: TOUCH_SELECT_HOLD_MS + 40, moved: true, cancelled: false })).toBe(false);
    expect(shouldFireLongPress({ elapsedMs: TOUCH_SELECT_HOLD_MS + 40, moved: false, cancelled: true })).toBe(false);
  });

  test("a swipe past the movement tolerance is not a tap", () => {
    expect(pointerMovedBeyond({ x: 10, y: 10 }, { x: 12, y: 11 })).toBe(false);
    expect(pointerMovedBeyond({ x: 10, y: 10 }, { x: 10, y: 28 })).toBe(true);
  });

  test("a vertical swipe past the scroll threshold never counts as a tap or long-press", () => {
    expect(isVerticalScrollIntent({ x: 10, y: 10 }, { x: 11, y: 20 })).toBe(true);
    expect(touchMovedOrScrolled({ x: 10, y: 10 }, { x: 11, y: 20 })).toBe(true);
    expect(shouldFireLongPress({ elapsedMs: TOUCH_SELECT_HOLD_MS + 40, moved: true, cancelled: false })).toBe(false);
    expect(classifyTouchRelease({ moved: true, cancelled: false, longPressFired: false })).toBe("none");
  });
});
