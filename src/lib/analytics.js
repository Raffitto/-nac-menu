import { markMenuActivity } from "./sessionAttribution";
import { normalizeSessionDurationSeconds } from "./sessionMetricsConfig";
import { getBusinessDayRange } from "../dashboard/utils/businessDay";
import { supabaseMenuTrack, isMenuTrackConfigured } from "./supabaseMenuTrack";
import {
  recordMenuTrackFailure,
  recordMenuTrackSuccess,
} from "./menuTrackingDiagnostics";

const SESSION_KEY = "nac_menu_session_id";
const SESSION_START_KEY = "nac_menu_session_start";
const SESSION_LOGGED_KEY = "nac_menu_qr_session_logged";
const DEFAULT_BRANCH_ID =
  process.env.REACT_APP_NAC_BRANCH_ID || "khobar";

/** Review QR visits must not create menu_events or menu sessions. */
export function isReviewQrVisit() {
  return typeof window !== "undefined" && window.__NAC_REVIEW_MODE__ === true;
}

/** Existing menu session id only — never creates one (for review portal linking). */
export function getMenuSessionIdOptional() {
  try {
    return localStorage.getItem(SESSION_KEY) || null;
  } catch {
    return null;
  }
}

export function getSessionId() {
  if (isReviewQrVisit()) return getMenuSessionIdOptional();
  return getOrCreateSessionId();
}

export function createSecureSessionId() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    const id = crypto.randomUUID();
    if (typeof id === "string" && id.length > 0) return id;
  }
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return null;
}

function getOrCreateSessionId() {
  if (isReviewQrVisit()) return getMenuSessionIdOptional();
  try {
    const existing = localStorage.getItem(SESSION_KEY);
    if (existing) return existing;
  } catch {
    /* storage can be unavailable; a new id still must not be a timestamp */
  }
  const id = createSecureSessionId();
  if (!id) return null;
  try {
    localStorage.setItem(SESSION_KEY, id);
  } catch {
    /* the id is still unguessable for this call */
  }
  return id;
}

/**
 * Returns true the first time it's called for a new session (new session_id).
 * Used to fire qr_session_start only once per unique visitor.
 */
export function isNewSession() {
  try {
    return localStorage.getItem(SESSION_LOGGED_KEY) !== "true";
  } catch {
    return false;
  }
}

export function markSessionLogged() {
  try {
    localStorage.setItem(SESSION_LOGGED_KEY, "true");
  } catch {}
}

export function getSessionStartTime() {
  if (isReviewQrVisit()) return Date.now();
  try {
    let t = localStorage.getItem(SESSION_START_KEY);
    if (!t) {
      t = String(Date.now());
      localStorage.setItem(SESSION_START_KEY, t);
    }
    return Number(t);
  } catch {
    return Date.now();
  }
}

export function getSessionDurationSeconds() {
  const raw = Math.round((Date.now() - getSessionStartTime()) / 1000);
  return normalizeSessionDurationSeconds(raw);
}

function getDeviceType() {
  if (typeof navigator === "undefined") return "unknown";
  const ua = navigator.userAgent || "";
  if (/tablet|ipad|playbook|silk/i.test(ua)) return "tablet";
  if (/mobile|iphone|ipod|android.*mobile|webos|blackberry/i.test(ua))
    return "mobile";
  return "desktop";
}

/**
 * Stable id for analytics (not necessarily unique globally; scoped by category + section).
 */
export function makeMenuItemId(categoryId, sectionTitleEn, itemNameEn) {
  const slug = (s) =>
    String(s)
      .toLowerCase()
      .trim()
      .replace(/\s+/g, "-")
      .replace(/[^a-z0-9\u0600-\u06ff-]/gi, "");
  return [categoryId, slug(sectionTitleEn), slug(itemNameEn)]
    .filter(Boolean)
    .join("::");
}

/**
 * Fire-and-forget Supabase insert. Never throws; failures stay off the critical path.
 */
export function trackEvent(payload) {
  if (!isMenuTrackConfigured() || !payload?.event_type) return;
  if (isReviewQrVisit()) return;

  markMenuActivity();
  const session_id = getOrCreateSessionId();
  if (!session_id) return;
  const branch_id = payload.branch_id ?? DEFAULT_BRANCH_ID;

  const baseMetadata = {
    page_path:
      typeof window !== "undefined"
        ? `${window.location.pathname}${window.location.search || ""}`
        : null,
    referrer:
      typeof document !== "undefined" ? document.referrer || null : null,
    user_agent:
      typeof navigator !== "undefined" ? navigator.userAgent : null,
    device_type: getDeviceType(),
  };

  const row = {
    event_type: payload.event_type,
    branch_id,
    session_id,
    language: payload.language ?? null,
    category_id: payload.category_id ?? null,
    section_id: payload.section_id ?? null,
    item_id: payload.item_id ?? null,
    item_name_en: payload.item_name_en ?? null,
    item_name_ar: payload.item_name_ar ?? null,
    search_query: payload.search_query ?? null,
    selected_allergens: payload.selected_allergens ?? null,
    add_on_name: payload.add_on_name ?? null,
    metadata: {
      ...baseMetadata,
      ...(payload.metadata && typeof payload.metadata === "object"
        ? payload.metadata
        : {}),
    },
  };

  void supabaseMenuTrack
    .from("menu_events")
    .insert(row, { returning: "minimal" })
    .then(({ error }) => {
      if (error) {
        recordMenuTrackFailure(row.event_type, error);
        return;
      }
      recordMenuTrackSuccess(row.event_type, row.branch_id);
      if (process.env.NODE_ENV === "development") {
        // eslint-disable-next-line no-console
        console.info("[menu_events] insert OK", {
          event_type: row.event_type,
          branch_id: row.branch_id,
          session_id: row.session_id?.slice(0, 8),
          business_day: getBusinessDayRange(),
        });
      }
    })
    .catch((err) => {
      recordMenuTrackFailure(row.event_type, err);
    });
}

export { getMenuTrackingDiagnostics, clearMenuTrackingDiagnostics } from "./menuTrackingDiagnostics";

/** Category navigation — canonical `category_open` for BI funnel. */
export function trackCategoryOpen({
  language,
  category_id,
  metadata = {},
}) {
  if (!category_id) return;
  trackEvent({
    event_type: "category_open",
    language,
    category_id,
    metadata,
  });
}

/** Top-level menu tab (Dinner | Desserts | Drinks). */
export function trackMenuTabOpen({ language, hostCategoryId, tabId, sourceCategoryId, menuMode }) {
  const categoryId = sourceCategoryId || hostCategoryId;
  trackEvent({
    event_type: "menu_tab_open",
    language,
    category_id: hostCategoryId,
    metadata: {
      tab_id: tabId,
      source_category_id: sourceCategoryId,
      menu_mode: menuMode,
    },
  });
  trackCategoryOpen({
    language,
    category_id: categoryId,
    metadata: { source: "menu_tab", tab_id: tabId, host_category_id: hostCategoryId },
  });
}

/** Section entered via pill navigation. */
export function trackSectionOpen({
  language,
  sourceCategoryId,
  hostCategoryId,
  sectionTitleEn,
  menuTabId,
}) {
  const slug = String(sectionTitleEn || "")
    .toLowerCase()
    .replaceAll(" ", "-");
  trackEvent({
    event_type: "section_open",
    language,
    category_id: sourceCategoryId,
    section_id: slug,
    metadata: {
      host_category_id: hostCategoryId,
      menu_tab_id: menuTabId || sourceCategoryId,
    },
  });
}

/** Add-on opened from item modal. */
export function trackAddOnOpen({ language, categoryId, sectionTitleEn, menuItem, addOn }) {
  trackEvent({
    event_type: "add_on_click",
    language,
    category_id: categoryId,
    item_name_en: menuItem?.en,
    item_name_ar: menuItem?.ar,
    add_on_name: addOn?.en,
    metadata: { add_on_name_ar: addOn?.ar, source: "add_on_open" },
  });
}

/** Helper for review button clicks (wire to actual button when it exists). */
export function trackReviewClick(language) {
  trackEvent({
    event_type: "review_click",
    language,
    metadata: { target: "google_review" },
  });
}

/** Helper for reservation button clicks (wire to actual button when it exists). */
export function trackReservationClick(language) {
  trackEvent({
    event_type: "reservation_click",
    language,
    metadata: { target: "reservation_link" },
  });
}

/** Generic external link click (Maps, social, etc.). */
export function trackExternalLinkClick(label, href) {
  trackEvent({
    event_type: "external_link_click",
    metadata: { label, href },
  });
}

/** Track time_spent once on page hide / unload. */
export function trackTimeSpent(language) {
  trackEvent({
    event_type: "time_spent",
    language,
    metadata: {
      duration_seconds: getSessionDurationSeconds(),
    },
  });
}
