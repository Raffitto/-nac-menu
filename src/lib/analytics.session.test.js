import fs from "fs";
import path from "path";
import { createSecureSessionId } from "./analytics";

test("a new menu session id is not a timestamp", () => {
  const source = fs.readFileSync(path.resolve("src/lib/analytics.js"), "utf8");
  expect(source).not.toContain("session-${Date.now()}");
  expect(source).not.toContain("nac-${Date.now()}");
  const bytes = new Uint8Array(16);
  bytes.fill(0xab);
  const previous = global.crypto;
  global.crypto = {
    getRandomValues(target) {
      target.set(bytes);
      return target;
    },
  };
  const id = createSecureSessionId();
  global.crypto = previous;
  expect(id).toBe("abababab-abab-4bab-abab-abababababab");
  expect(id.startsWith("session-")).toBe(false);
});
