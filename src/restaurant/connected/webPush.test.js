import { WEB_PUSH_STATUS } from "./webPush";

test("background web push stays off without a push server", () => {
  expect(WEB_PUSH_STATUS.enabled).toBe(false);
  expect(WEB_PUSH_STATUS.standard).toMatch(/Push API/);
  expect(WEB_PUSH_STATUS.foreground).toMatch(/events/);
});
