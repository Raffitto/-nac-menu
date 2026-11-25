const ALERTED_KEY = "nac-kds-alerted";
const ACK_KEY = "nac-kds-acknowledged";

export function readStoredIds(storage, key) {
  try {
    const parsed = JSON.parse(storage?.getItem(key) || "[]");
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}

export function unseenKitchenTickets(tickets = [], alertedIds = []) {
  const seen = new Set(alertedIds);
  return tickets.filter((ticket) => ticket?.status === "queued" && ticket.id && !seen.has(ticket.id));
}

export function unseenKitchenLines(items = [], alertedIds = []) {
  const seen = new Set(alertedIds);
  return items.filter((item) => item?.status === "queued" && item.id && !seen.has(`line:${item.id}`));
}

export function shouldPlayKitchenAlert({ soundOn = false, muted = false, unseenIds = [] } = {}) {
  return soundOn === true && muted !== true && unseenIds.length > 0;
}

export function rememberTicketIds(storage, key, current, ids) {
  const next = [...new Set([...current, ...ids.filter(Boolean)])];
  storage?.setItem(key, JSON.stringify(next));
  return next;
}

export function playKitchenChime(volume = 0.4) {
  const Context = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Context) return false;
  const context = new Context();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  const level = Math.min(1, Math.max(0, Number(volume) || 0));
  oscillator.frequency.value = 880;
  gain.gain.value = level;
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + 0.15);
  oscillator.onended = () => context.close?.();
  return true;
}

export const KDS_STORAGE = Object.freeze({ alerted: ALERTED_KEY, acknowledged: ACK_KEY });
