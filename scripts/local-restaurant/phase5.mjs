import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

const FILES = [
  "phase5-reservations.mjs",
  "phase5-service.mjs",
  "phase5-analytics.mjs",
  "phase5-config.mjs",
  "phase5-security.mjs",
];

const handlers = [];
for (const file of FILES) {
  const url = new URL(`./${file}`, import.meta.url);
  if (!existsSync(url)) continue;
  const loaded = await import(pathToFileURL(url.pathname).href);
  handlers.push(...Object.entries(loaded)
    .filter(([name, value]) => name.startsWith("handlePhase5") && typeof value === "function")
    .map(([, value]) => value));
}

export async function handlePhase5(client, session, body) {
  for (const handler of handlers) {
    const result = await handler(client, session, body);
    if (result) return result;
  }
  return null;
}
