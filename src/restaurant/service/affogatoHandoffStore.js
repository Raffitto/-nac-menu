/**
 * Durable Affogato handoff confirmations. Idempotent. Not a second order line.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { recordAffogatoHandoff } from "./affogatoHandoff.js";

const DEFAULT_PATH = "staging/recipe-evidence/state/affogato-handoffs.json";

function load(path) {
  if (!existsSync(path)) return { handoffs: {} };
  return JSON.parse(readFileSync(path, "utf8"));
}

function save(path, state) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(tmp, path);
}

export function createAffogatoHandoffStore(path = process.env.NAC_AFFOGATO_HANDOFF_STATE || DEFAULT_PATH) {
  return {
    confirm({ orderItemId, role }) {
      const state = load(path);
      const existing = state.handoffs[orderItemId];
      if (existing?.confirmed) {
        return { ok: true, idempotent: true, handoff: existing };
      }
      const recorded = recordAffogatoHandoff({ orderItemId, role });
      if (!recorded.ok) return recorded;
      state.handoffs[orderItemId] = recorded.handoff;
      save(path, state);
      return { ok: true, idempotent: false, handoff: recorded.handoff };
    },
    get(orderItemId) {
      return load(path).handoffs[orderItemId] || null;
    },
    clear(orderItemId) {
      const state = load(path);
      delete state.handoffs[orderItemId];
      save(path, state);
    },
  };
}
