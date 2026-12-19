import { readFileSync } from "node:fs";
import path from "node:path";
import { broadcastServiceHttp, SERVICE_REALTIME_EVENT, SERVICE_REALTIME_TOPIC, serviceBroadcastRequest } from "./serviceBroadcast";

test("the write broadcast uses the same topic and event the kitchen subscribes to", () => {
  const request = serviceBroadcastRequest("https://staging.example", "public-key", "khobar", { revision: 1 });
  const body = JSON.parse(request.init.body);
  expect(request.url).toBe("https://staging.example/realtime/v1/api/broadcast");
  expect(body.messages[0].topic).toBe(SERVICE_REALTIME_TOPIC);
  expect(body.messages[0].event).toBe(SERVICE_REALTIME_EVENT);
  expect(body.messages[0].payload.patch.revision).toBe(1);
  const subscriber = readFileSync(path.join(process.cwd(), "src/restaurant/devApi/realtime.js"), "utf8");
  expect(subscriber).toContain("SERVICE_REALTIME_TOPIC");
  expect(subscriber).toContain("SERVICE_REALTIME_EVENT");
  expect(subscriber).not.toContain('event: "service"');
});

test("the broadcast is awaited before the caller continues", async () => {
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let finished = false;
  const pending = broadcastServiceHttp({
    url: "https://staging.example",
    apiKey: "public-key",
    branchId: "khobar",
    patch: { revision: 2 },
    fetchImpl: () => gate.then(() => ({ ok: true })),
  }).then((ms) => {
    finished = true;
    return ms;
  });
  await Promise.resolve();
  expect(finished).toBe(false);
  release();
  const ms = await pending;
  expect(finished).toBe(true);
  expect(ms).toBeGreaterThanOrEqual(0);
});
