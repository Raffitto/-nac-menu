export const TOUCH_SELECT_HOLD_MS = 450;
export const TOUCH_SELECT_MOVE_PX = 10;
export const TOUCH_SELECT_SCROLL_PX = 8;

export function pointerMovedBeyond(start, current, tolerance = TOUCH_SELECT_MOVE_PX) {
  if (!start || !current) return false;
  const dx = Number(current.x) - Number(start.x);
  const dy = Number(current.y) - Number(start.y);
  return Math.hypot(dx, dy) > tolerance;
}

export function isVerticalScrollIntent(start, current, threshold = TOUCH_SELECT_SCROLL_PX) {
  if (!start || !current) return false;
  const dx = Math.abs(Number(current.x) - Number(start.x));
  const dy = Math.abs(Number(current.y) - Number(start.y));
  return dy >= threshold && dy > dx;
}

export function touchMovedOrScrolled(start, current) {
  return pointerMovedBeyond(start, current) || isVerticalScrollIntent(start, current);
}

export function classifyTouchRelease({
  moved = false,
  cancelled = false,
  longPressFired = false,
} = {}) {
  if (cancelled || moved || longPressFired) return "none";
  return "open";
}

export function shouldFireLongPress({
  elapsedMs = 0,
  moved = false,
  cancelled = false,
  holdMs = TOUCH_SELECT_HOLD_MS,
} = {}) {
  return !moved && !cancelled && elapsedMs >= holdMs;
}
