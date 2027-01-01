import "../../staff.css";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { openSimulatedService } from "../contracts";
import { loadServiceSnapshot, saveServiceSnapshot } from "../model";
import {
  guestName,
  openSessionForTable,
  orderForSession,
  reservationByTable,
  ticketForOrder,
} from "../service/serviceShared";
import { usesHostedRestaurantAuth } from "../devApi/endpoint";
import { createRestaurantSync, restaurantSyncIntervalMs } from "../devApi/sync";
import { khobarCatalogueLines, menuFromLines } from "./catalogueView";
import {
  devAct,
  devIntelligence,
  devDemoLogin,
  devListen,
  devLogin,
  devLogout,
  devState,
  devToken,
  emptyServiceState,
  openTableOnServer,
  setDevToken,
} from "./devService";
import { localDemoAccount, localDemoBrowser } from "../localDemoAccess";
import {
  COURSES,
  checkTotal,
  discountAttempt,
  elapsedLabel,
  groupCatalogue,
  kitchenLabel,
  markOrderServed,
  noticeFor,
  openTableOrder,
  placeTables,
  posMoney,
  readMap,
  readScopedWaiterDraftRecords,
  readScopedWaiterDraftSnapshot,
  reconcileWaiterSendLines,
  acceptedWaiterClientKeys,
  rememberCourses,
  rememberSeating,
  seatCaption,
  resolveStation,
  sendToStation,
  selectionError,
  stagedPrice,
  stationLabel,
  nextWaiterDraftId,
  restoreWaiterDrafts,
  writeScopedWaiterDrafts,
  orderLineSummary,
  unitPriceOf,
  tableTone,
  CLOCK_KEY,
  COURSE_KEY,
} from "./posActions";
import { dedupeOrderableLines } from "../service/posCatalogue";
import { partitionHeld, rankProducts, seatTarget } from "../pro/posSpeed";
import { stageOpenCheck, stagePreviousVisit } from "../pro/phase5";
import "./waiterPos.css";

function resolveStorage(override, kind) {
  if (override) return override;
  if (process.env.NODE_ENV === "test" || typeof window === "undefined") return null;
  return kind === "session" ? window.sessionStorage : window.localStorage;
}

function pushDigit(current, digit) {
  if (current === "0") return digit === "0" ? "0" : digit;
  const next = Number(`${current}${digit}`);
  if (!Number.isInteger(next) || next > 20) return current;
  return String(next);
}

function Icon({ d }) {
  return (
    <svg className="pos-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  home: "M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z",
  orders: "M12 7v5l3 2M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z",
  tables: "M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z",
  plus: "M12 5v14M5 12h14",
  print: "M7 8V4h10v4M7 16H5a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-2M7 14h10v6H7z",
  kitchen: "M6 3v10a3 3 0 0 0 3 3h0a3 3 0 0 0 3-3V3M8 21h2M18 3v7M16 10h4M18 10v11",
  bar: "M8 3h8l-1 7a3 3 0 0 1-6 0L8 3zM7 21h10M9 14v7M15 14v7",
  void: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM7 12h10",
  discount: "M12 3l2.2 4.6L19 8.2l-3.5 3.4.8 4.9L12 14.8 7.7 16.5l.8-4.9L5 8.2l4.8-.6z",
  notes: "M7 3h8l4 4v14H7zM15 3v4h4M9 12h6M9 16h6",
  tags: "M4 12V5h7l9 9-7 7zM8.5 8.5h.01",
  more: "M6 12h.01M12 12h.01M18 12h.01",
};

const NAV = [
  { id: "home", label: "Home", icon: "home" },
  { id: "orders", label: "Orders", icon: "orders" },
  { id: "tables", label: "Tables", icon: "tables" },
  { id: "new", label: "New", icon: "plus" },
];

const ACTIONS = [
  { id: "kitchen", label: "Send to Kitchen", icon: "kitchen" },
  { id: "bar", label: "Send to Bar", icon: "bar" },
  { id: "print", label: "Print", icon: "print" },
  { id: "void", label: "Void", icon: "void" },
  { id: "discount", label: "Discount", icon: "discount" },
  { id: "notes", label: "Notes", icon: "notes" },
  { id: "tags", label: "Tags", icon: "tags" },
  { id: "more", label: "More", icon: "more" },
];

const TONE_WORD = { free: "Free", seated: "Seated", dining: "Dining", closed: "Closed" };

function Photo({ src, label }) {
  const [failed, setFailed] = useState(false);
  if (!src || failed) return <span className="pos-photo-fallback" aria-hidden="true">{(label || "?").slice(0, 1)}</span>;
  return <img src={src} alt="" onError={() => setFailed(true)} />;
}

function Backdrop({ label, children, onClose }) {
  return (
    <div className="pos-backdrop" onMouseDown={onClose}>
      <div
        className="pos-sheet"
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onMouseDown={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </div>
  );
}

export default function WaiterPos({ lines = null, storage = null, clockStorage = null, now = null, databaseMode = false, favoriteIds = null, branchId = "khobar", staffId = null }) {
  const catalogueLines = useMemo(() => lines || khobarCatalogueLines(), [lines]);
  const draftSaveFailed = useRef(false);
  const dirtySessions = useRef(new Set());
  const skipDraftPersist = useRef(true);
  const draftBaseline = useRef({});
  const draftTombstones = useRef({});
  const unpersistedLines = useRef(new Set());
  const sending = useRef(false);
  const revisionRef = useRef(0);
  const [devSession, setDevSession] = useState(null);
  const [pilotClosed, setPilotClosed] = useState(false);
  const [serviceLoaded, setServiceLoaded] = useState(false);
  const hostedAuth = usesHostedRestaurantAuth();
  const [restaurant, setRestaurant] = useState(() => {
    const menu = menuFromLines(lines || khobarCatalogueLines());
    if (databaseMode) return { state: emptyServiceState(), menu };
    const active = resolveStorage(storage, "local");
    let loaded = null;
    try {
      loaded = active ? loadServiceSnapshot(active, branchId, { menu }) : null;
    } catch {
      loaded = null;
    }
    return loaded?.ok ? loaded.restaurant : openSimulatedService(branchId, { menu }).restaurant;
  });
  const [frame, setFrame] = useState(0);
  const [view, setView] = useState("tables");
  const [zoneId, setZoneId] = useState(() => (
    restaurant.state.floors.find((floor) => floor.id === "indoor")?.id || restaurant.state.floors[0]?.id || ""
  ));
  const [pickedId, setPickedId] = useState(null);
  const [activeTableId, setActiveTableId] = useState(null);
  const [keypad, setKeypad] = useState(null);
  const draftUserId = staffId || devSession?.email || ((databaseMode && hostedAuth) ? "" : "waiter-terminal");
  const draftBranchId = restaurant.state.branchId || branchId;
  const draftScope = draftUserId ? `${draftBranchId}|${draftUserId}` : "";
  const [draftBag, setDraftBag] = useState(() => {
    const userId = staffId || ((databaseMode && usesHostedRestaurantAuth()) ? "" : "waiter-terminal");
    const scope = userId ? `${restaurant.state.branchId || branchId}|${userId}` : "";
    if (!scope) return { scope: "", drafts: {} };
    return {
      scope,
      drafts: restoreWaiterDrafts({
        state: restaurant.state,
        branchId: restaurant.state.branchId || branchId,
        userId,
        records: readScopedWaiterDraftRecords(resolveStorage(storage, "local")),
      }),
    };
  });
  const drafts = draftBag.scope === draftScope ? draftBag.drafts : {};
  const setDrafts = (updater) => {
    setDraftBag((prev) => {
      const current = prev.scope === draftScope ? prev.drafts : {};
      const next = typeof updater === "function" ? updater(current) : updater;
      const draftsNext = next && typeof next === "object" ? next : {};
      new Set([...Object.keys(current), ...Object.keys(draftsNext)]).forEach((sessionId) => {
        if (JSON.stringify(current[sessionId] || []) !== JSON.stringify(draftsNext[sessionId] || [])) {
          dirtySessions.current.add(sessionId);
        }
      });
      return { scope: draftScope, drafts: draftsNext };
    });
  };
  const [selectedKey, setSelectedKey] = useState(null);
  const [activeCourse, setActiveCourse] = useState(COURSES[0]);
  const [showCourses, setShowCourses] = useState(false);
  const [categoryId, setCategoryId] = useState(null);
  const [sectionId, setSectionId] = useState(null);
  const [query, setQuery] = useState("");
  const [favorites, setFavorites] = useState(() => (Array.isArray(favoriteIds) ? favoriteIds : []));
  const [priceDecision, setPriceDecision] = useState(null);
  const [priceQueue, setPriceQueue] = useState([]);
  const [pairings, setPairings] = useState([]);
  const [composer, setComposer] = useState(null);
  const [sheet, setSheet] = useState(null);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [sendBusy, setSendBusy] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [clock, setClock] = useState(() => now ?? Date.now());

  const localStore = resolveStorage(storage, "local");
  const clocks = resolveStorage(clockStorage, "session");

  useEffect(() => {
    if (!databaseMode) return undefined;
    devIntelligence({ action: "favorites" }).then((result) => {
      if (result?.ok) setFavorites(result.itemIds || []);
    });
    devIntelligence({ action: "pairings" }).then((result) => {
      if (result?.ok) setPairings(result.pairings || []);
    });
    return undefined;
  }, [databaseMode]);

  useEffect(() => {
    if (now != null) {
      setClock(now);
      return undefined;
    }
    const timer = setInterval(() => setClock(Date.now()), 15000);
    return () => clearInterval(timer);
  }, [now]);

  useEffect(() => {
    if (databaseMode || !localStore) return undefined;
    saveServiceSnapshot(localStore, restaurant);
    return undefined;
  }, [databaseMode, localStore, restaurant, frame]);

  useEffect(() => {
    if (!draftScope) {
      setDraftBag({ scope: "", drafts: {} });
      return;
    }
    setDraftBag((prev) => {
      if (prev.scope !== draftScope) {
        skipDraftPersist.current = true;
        const drafts = restoreWaiterDrafts({
          state: restaurant.state,
          branchId: draftBranchId,
          userId: draftUserId,
          records: readScopedWaiterDraftRecords(localStore),
        });
        draftBaseline.current = drafts;
        return { scope: draftScope, drafts };
      }
      const records = Object.entries(prev.drafts).map(([sessionId, lines]) => {
        const session = (restaurant.state.sessions || []).find((row) => row.id === sessionId);
        return {
          branchId: draftBranchId,
          userId: draftUserId,
          tableId: session?.tableId || "",
          sessionId,
          lines,
        };
      });
      const drafts = restoreWaiterDrafts({
        state: restaurant.state,
        branchId: draftBranchId,
        userId: draftUserId,
        records,
      });
      if (!dirtySessions.current.size) draftBaseline.current = drafts;
      return { scope: draftScope, drafts };
    });
  }, [localStore, restaurant.state, draftBranchId, draftUserId, draftScope]);

  useEffect(() => {
    if (!draftScope || typeof window === "undefined") return undefined;
    function onStorage(event) {
      if (event.key !== "nac-waiter-pos-drafts:v2") return;
      const records = readScopedWaiterDraftRecords(localStore);
      const restored = restoreWaiterDrafts({
        state: restaurant.state,
        branchId: draftBranchId,
        userId: draftUserId,
        records,
      });
      setDraftBag((prev) => {
        const drafts = { ...restored };
        dirtySessions.current.forEach((sessionId) => {
          const record = records.find((row) => row.sessionId === sessionId && row.userId === draftUserId && row.branchId === draftBranchId);
          const merged = writeScopedWaiterDrafts(localStore, {
            branchId: draftBranchId,
            userId: draftUserId,
            drafts: { [sessionId]: prev.drafts[sessionId] || [] },
            sessions: restaurant.state.sessions,
            baselines: { [sessionId]: draftBaseline.current[sessionId] || [] },
            tombstones: { [sessionId]: [...(draftTombstones.current[sessionId] || [])] },
          });
          const nextLines = merged?.drafts?.[sessionId] || [];
          if (nextLines.length) drafts[sessionId] = nextLines;
          else delete drafts[sessionId];
          if (record) draftBaseline.current = { ...draftBaseline.current, [sessionId]: nextLines };
        });
        draftBaseline.current = { ...drafts, ...draftBaseline.current };
        Object.keys(drafts).forEach((sessionId) => {
          if (!dirtySessions.current.has(sessionId)) draftBaseline.current[sessionId] = drafts[sessionId];
        });
        return { scope: draftScope, drafts };
      });
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [localStore, restaurant.state, draftBranchId, draftUserId, draftScope]);

  useEffect(() => {
    if (!draftScope || draftBag.scope !== draftScope) return;
    if (skipDraftPersist.current) {
      skipDraftPersist.current = false;
      return;
    }
    const dirty = [...dirtySessions.current];
    if (!dirty.length) return;
    const draftsToWrite = {};
    dirty.forEach((sessionId) => {
      draftsToWrite[sessionId] = draftBag.drafts[sessionId] || [];
    });
    dirtySessions.current = new Set();
    const baselines = {};
    const tombstones = {};
    dirty.forEach((sessionId) => {
      baselines[sessionId] = draftBaseline.current[sessionId] || [];
      tombstones[sessionId] = [...(draftTombstones.current[sessionId] || [])];
    });
    const saved = writeScopedWaiterDrafts(localStore, {
      branchId: draftBranchId,
      userId: draftUserId,
      drafts: draftsToWrite,
      sessions: restaurant.state.sessions,
      baselines,
      tombstones,
    });
    if (saved?.ok === false && saved.reason === "storage_unavailable") {
      draftSaveFailed.current = true;
      setNotice("Not saved on this device.");
    } else if (saved?.ok) {
      draftSaveFailed.current = false;
      dirty.forEach((sessionId) => {
        draftBaseline.current[sessionId] = saved.drafts?.[sessionId] || [];
        (saved.drafts?.[sessionId] || []).forEach((line) => unpersistedLines.current.delete(line.localId));
      });
      const reconciled = { ...draftBag.drafts };
      let changed = false;
      dirty.forEach((sessionId) => {
        const nextLines = saved.drafts?.[sessionId] || [];
        if (JSON.stringify(reconciled[sessionId] || []) !== JSON.stringify(nextLines)) {
          changed = true;
          if (nextLines.length) reconciled[sessionId] = nextLines;
          else delete reconciled[sessionId];
        }
      });
      if (changed) {
        skipDraftPersist.current = true;
        setDraftBag({ scope: draftScope, drafts: reconciled });
      }
    }
  }, [localStore, draftBag, restaurant.state.sessions, draftBranchId, draftUserId, draftScope]);

  useEffect(() => {
    if (!databaseMode || (!hostedAuth && !devToken())) return undefined;
    let stop = false;
    devState().then((data) => {
      if (stop) return;
      if (data?.reason === "service_unavailable") {
        setNotice("The restaurant service did not respond. Open tables are unavailable.");
        return;
      }
      if (data?.reason === "pilot_disabled") {
        setPilotClosed(true);
        setDevSession(null);
        return;
      }
      if (!data?.state || !data.role) return;
      setServiceLoaded(true);
      revisionRef.current = data.revision || data.state.revision || 0;
      setRestaurant((prev) => ({ ...prev, state: data.state }));
      setDevSession({ ok: true, role: data.role, email: data.email });
    });
    return () => {
      stop = true;
    };
  }, [databaseMode, hostedAuth]);

  useEffect(() => {
    const demoAccess = databaseMode && !hostedAuth && localDemoBrowser();
    if (!demoAccess) return undefined;
    const account = localDemoAccount("waiter", "khobar");
    if (!account) return undefined;
    let stop = false;
    (async () => {
      if (devToken()) {
        const existing = await devState();
        if (stop) return;
        if (existing?.state && existing.role) return;
        setDevToken("");
      }
      const result = await devDemoLogin(account.email, account.role);
      if (stop || !result?.ok || !result.token) return;
      setDevToken(result.token);
      setDevSession(result);
      setNotice("Signed in as the Khobar waiter.");
    })();
    return () => {
      stop = true;
    };
  }, [databaseMode, hostedAuth]);

  useEffect(() => {
    if (!databaseMode || !devSession) return undefined;
    let stop = false;
    const sync = createRestaurantSync({
      isHidden: () => typeof document !== "undefined" && document.visibilityState === "hidden",
      pull: async () => {
        const started = Date.now();
        const data = await devState(revisionRef.current || undefined);
        if (stop) return;
        if (data?.unchanged) {
          revisionRef.current = data.revision;
          return;
        }
        if (!data?.state) {
          if (data?.reason === "service_unavailable") {
            setNotice("The restaurant service did not respond. Nothing was changed.");
            return;
          }
          if (data?.reason === "pilot_disabled") {
            setPilotClosed(true);
            setDevSession(null);
            return;
          }
          if (data?.reason === "sign_in_required") {
            setDevToken("");
            setDevSession(null);
          }
          return;
        }
        setServiceLoaded(true);
        setNotice("");
        revisionRef.current = data.revision || data.state.revision || 0;
        setRestaurant((prev) => ({ ...prev, state: data.state }));
        if (typeof document !== "undefined") {
          document.documentElement.dataset.restaurantSyncMs = String(Date.now() - started);
        }
      },
    });
    sync.request(true);
    const timer = setInterval(() => sync.request(false), restaurantSyncIntervalMs("waiter"));
    const stopListen = devListen(() => sync.request(true));
    function onVisible() {
      if (document.visibilityState === "visible") sync.request(true);
    }
    function onOnline() {
      sync.request(true);
    }
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      stop = true;
      clearInterval(timer);
      stopListen();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [databaseMode, devSession]);

  useEffect(() => {
    if (!databaseMode || typeof document === "undefined") return undefined;
    const link = document.createElement("link");
    link.rel = "manifest";
    link.href = "/waiter.webmanifest";
    link.dataset.waiterManifest = "1";
    document.head.appendChild(link);
    return () => link.remove();
  }, [databaseMode]);

  useEffect(() => {
    if (typeof document !== "undefined") document.title = "NAC Waiter";
  }, []);

  useEffect(() => {
    function onKey(event) {
      if (event.key !== "Escape") return;
      setKeypad(null);
      setComposer(null);
      setSheet(null);
      setPickedId(null);
      setTicketOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const bump = () => setFrame((value) => value + 1);
  const state = restaurant.state;
  const groups = useMemo(() => groupCatalogue(catalogueLines), [catalogueLines]);
  const category = groups.find((row) => row.id === categoryId) || groups.find((row) => row.name === "Daytime") || groups[0] || null;
  const section = category?.sections.find((row) => row.id === sectionId) || null;
  const table = state.tables.find((row) => row.id === activeTableId) || null;
  const session = table ? openSessionForTable(state, table.id) : null;
  const order = session ? orderForSession(state, session.id) : null;
  const ticket = order ? ticketForOrder(state, order.id) : null;
  const reservation = session
    ? state.reservations.find((row) => row.id === session.reservationId) || reservationByTable(state, table?.id)
    : null;
  const staged = session ? (drafts[session.id] || []) : [];
  const covers = Number.isFinite(reservation?.partySize) ? reservation.partySize : null;
  const total = checkTotal(order?.items, staged);
  const courseMap = readMap(clocks, COURSE_KEY);
  const seatingMap = readMap(clocks, CLOCK_KEY);
  const needle = query.trim().toLowerCase();
  const recentIds = (order?.items || []).map((item) => item.itemId).filter(Boolean);
  const recentNames = new Set((order?.items || []).map((item) => String(item.name || "").trim().toLowerCase()));
  const orderableLines = dedupeOrderableLines(catalogueLines);
  const results = needle
    ? rankProducts(orderableLines, { query: needle, recentIds, favorites })
    : rankProducts(orderableLines, { query: "", recentIds, favorites, limit: 12 }).filter((line) => (line.recent && recentNames.has(String(line.name || "").trim().toLowerCase())) || line.favorite);

  function openOrder(tableId) {
    setActiveTableId(tableId);
    setPickedId(null);
    setView("order");
    setTicketOpen(false);
    setQuery("");
  }

  async function finishOpen(tableId, partySize, name) {
    const at = now ?? Date.now();
    if (databaseMode) {
      const result = await openTableOnServer(restaurant.state, {
        tableId,
        partySize,
        guestName: name,
        now: new Date(at),
      });
      if (result.state) {
        revisionRef.current = result.revision ?? result.state.revision ?? revisionRef.current;
        setRestaurant((prev) => ({ ...prev, state: result.state }));
      }
      if (!result.ok) {
        setNotice(noticeFor(result.reason));
        return;
      }
      if (result.created && result.session) rememberSeating(clocks, result.session.id, at);
      setKeypad(null);
      openOrder(tableId);
      setNotice("");
      return;
    }
    const result = openTableOrder(restaurant, {
      tableId,
      partySize,
      guestName: name,
      now: new Date(at),
    });
    bump();
    if (!result.ok) {
      setNotice(noticeFor(result.reason));
      return;
    }
    if (result.created) rememberSeating(clocks, result.session.id, at);
    setKeypad(null);
    openOrder(tableId);
    setNotice("");
  }

  function chooseTable(seat) {
    if (seat.active === false || seat.removed) {
      setNotice("This table is not in service.");
      return;
    }
    setPickedId((current) => (current === seat.id ? null : seat.id));
  }

  function startFromTable(seat) {
    const existing = openSessionForTable(state, seat.id);
    if (existing) {
      openOrder(seat.id);
      return;
    }
    const seated = reservationByTable(state, seat.id);
    if (seated && seat.status === "assigned" && Number.isInteger(seated.partySize) && seated.partySize > 0) {
      finishOpen(seat.id, seated.partySize, guestName(state, seated.guestId));
      return;
    }
    setPickedId(null);
    setKeypad({ tableId: seat.id, digits: "0", name: "Walk-in" });
  }

  function selectedLine() {
    if (!selectedKey) return null;
    const [kind, id] = selectedKey.split(":");
    if (kind === "staged") {
      const line = staged.find((row) => row.localId === selectedKey.slice(7));
      return line ? { kind, line } : null;
    }
    const item = order?.items.find((row) => row.id === id);
    return item ? { kind: "sent", item } : null;
  }

  function addStaged(next, replaceId) {
    if (!session) return;
    if (!replaceId) unpersistedLines.current.add(next.localId);
    setDrafts((prev) => {
      const current = prev[session.id] || [];
      const lines = replaceId
        ? current.map((row) => (row.localId === replaceId ? next : row))
        : [...current, next];
      return { ...prev, [session.id]: lines };
    });
    setSelectedKey(`staged:${next.localId}`);
    setComposer(null);
  }

  function commitComposer() {
    if (!composer || !session) return;
    const missing = selectionError(composer.line, composer.modifierIds);
    if (missing) {
      setNotice(missing);
      return;
    }
    const priced = stagedPrice(composer.line, composer.modifierIds, composer.quantity);
    if (!priced) {
      setNotice("That add-on is not on this product.");
      return;
    }
    const seated = seatTarget(covers, composer.seat);
    if (!seated.ok) {
      setNotice(seated.reason === "seat_not_in_party" ? "That seat is outside this party." : "Choose a seat or the whole table.");
      return;
    }
    const station = resolveStation(composer.line);
    addStaged({
      localId: composer.localId || nextWaiterDraftId({ branchId: draftBranchId, userId: draftUserId, sessionId: session.id }),
      itemId: composer.line.itemId,
      name: composer.line.name,
      quantity: priced.quantity,
      modifiers: priced.modifiers,
      instructions: [composer.allergy ? `Allergy: ${composer.allergy.trim()}` : "", composer.instructions.trim()].filter(Boolean).join(". ").slice(0, 140),
      course: composer.course || activeCourse,
      held: composer.held === true,
      seat: seated.seat,
      price: priced.price,
      unitPrice: priced.price / priced.quantity,
      categorySlug: composer.line.categorySlug || null,
      station: station.station,
    }, composer.localId);
  }

  function editStaged(line) {
    const source = catalogueLines.find((row) => row.itemId === line.itemId);
    if (!source) {
      setNotice("That product is not on this menu.");
      return;
    }
    setComposer({
      line: source,
      quantity: line.quantity,
      modifierIds: (line.modifiers || []).map((modifier) => modifier.id),
      instructions: line.instructions,
      course: line.course,
      localId: line.localId,
    });
  }

  function rememberTombstone(sessionId, localId) {
    if (!sessionId || !localId) return;
    const current = draftTombstones.current[sessionId] || new Set();
    current.add(localId);
    draftTombstones.current[sessionId] = current;
  }

  function removeStaged(localId) {
    if (!session) return;
    rememberTombstone(session.id, localId);
    setDrafts((prev) => ({
      ...prev,
      [session.id]: (prev[session.id] || []).filter((row) => row.localId !== localId),
    }));
    setSelectedKey(null);
    setNotice("Removed from the check.");
  }

  async function sendDestination(destination) {
    if (!session) {
      setNotice("Open a table before sending.");
      return;
    }
    if (sending.current) return;
    sending.current = true;
    setSendBusy(true);
    setNotice("Sending to the kitchen…");
    function currentSendable(lines) {
      const snapshot = readScopedWaiterDraftSnapshot(localStore);
      const record = (snapshot.records || []).find((row) => (
        row.sessionId === session.id && row.branchId === draftBranchId && row.userId === draftUserId
      ));
      return reconcileWaiterSendLines({
        localLines: lines,
        storedLines: record?.lines || [],
        tombstoneIds: [
          ...((record?.tombstones || []).map((row) => row.localId)),
          ...[...(draftTombstones.current[session.id] || [])],
        ],
        sentKeys: acceptedWaiterClientKeys(restaurant.state, session.id),
        storageOk: snapshot.ok === true,
        unpersistedIds: unpersistedLines.current,
      });
    }
    const reconciled = currentSendable(staged);
    if (reconciled.readError) {
      sending.current = false;
      setSendBusy(false);
      setNotice("Could not read the saved check. Try send again.");
      return;
    }
    if (reconciled.conflict) {
      setDrafts((prev) => ({ ...prev, [session.id]: reconciled.lines }));
      sending.current = false;
      setSendBusy(false);
      setNotice("The check changed. Review the lines and send again.");
      return;
    }
    const readyToSend = partitionHeld(reconciled.lines);
    if (!readyToSend.send.length) {
      sending.current = false;
      setSendBusy(false);
      setNotice(readyToSend.held.length ? "Held items stay on the check until you remove the hold." : noticeFor("nothing_to_send"));
      return;
    }
    if (databaseMode) {
      let latest = null;
      let unrouted = 0;
      const sentLocal = [];
      try {
      for (const line of readyToSend.send) {
        const again = currentSendable([line]);
        if (again.readError) {
          latest = { ok: false, reason: "draft_read_error" };
          break;
        }
        if (again.conflict || !again.lines.length) {
          latest = { ok: false, reason: "draft_conflict" };
          break;
        }
        const current = again.lines[0];
        if (
          current.quantity !== line.quantity
          || current.course !== line.course
          || current.instructions !== line.instructions
          || JSON.stringify(current.modifiers || []) !== JSON.stringify(line.modifiers || [])
        ) {
          latest = { ok: false, reason: "draft_conflict" };
          break;
        }
        latest = await devAct("addItem", [session.id, {
          itemId: current.itemId,
          quantity: current.quantity,
          modifierIds: (current.modifiers || []).map((modifier) => modifier.id),
          instructions: current.instructions || "",
          course: current.course,
          clientKey: current.localId,
        }], revisionRef.current);
        if (!latest?.ok) break;
        revisionRef.current = latest.revision ?? revisionRef.current;
        sentLocal.push(line.localId);
        if (latest.routed === false) unrouted += 1;
      }
      } catch {
        latest = { ok: false, reason: "service_unavailable" };
      } finally {
      sending.current = false;
      setSendBusy(false);
      }
      if (latest?.state) setRestaurant((prev) => ({ ...prev, state: latest.state }));
      if (sentLocal.length) {
        setDrafts((prev) => {
          const remaining = [...(prev[session.id] || [])];
          sentLocal.forEach((localId) => {
            rememberTombstone(session.id, localId);
            const index = remaining.findIndex((line) => line.localId === localId);
            if (index >= 0) remaining.splice(index, 1);
          });
          return { ...prev, [session.id]: remaining };
        });
        setSelectedKey(null);
      }
      if (!latest?.ok) {
        if (latest?.reason === "draft_read_error") {
          setNotice("Could not read the saved check. Try send again.");
          return;
        }
        if (latest?.reason === "draft_conflict") {
          const again = currentSendable(staged);
          if (!again.readError) setDrafts((prev) => ({ ...prev, [session.id]: again.lines }));
          setNotice(again.readError
            ? "Could not read the saved check. Try send again."
            : "The check changed. Review the lines and send again.");
          return;
        }
        setNotice(sentLocal.length
          ? "Some items were not accepted and stayed on the check."
          : noticeFor(latest?.reason));
        return;
      }
      if (readyToSend.held.length) {
        setNotice("Held items stay on the check until you remove the hold.");
        return;
      }
      setNotice(unrouted
        ? noticeFor("station_not_configured")
        : `Sent to ${latest.stationName || "the configured station"}.`);
      return;
    }
    const result = sendToStation(restaurant, session.id, readyToSend.send, destination);
    sending.current = false;
    setSendBusy(false);
    if (result.sent?.length) {
      const kitchen = readyToSend.send.filter((line) => resolveStation(line).station === "pass");
      const sentLocal = new Set(kitchen.slice(0, result.sent.length).map((line) => line.localId));
      sentLocal.forEach((localId) => rememberTombstone(session.id, localId));
      setDrafts((prev) => ({
        ...prev,
        [session.id]: (prev[session.id] || []).filter((line) => !sentLocal.has(line.localId)),
      }));
      rememberCourses(clocks, result.sent.map((row) => ({ id: row.item.id, course: row.course })));
      setSelectedKey(null);
    }
    if (!result.ok) {
      setNotice(noticeFor(result.reason));
      bump();
      return;
    }
    const heldDrinks = (result.held || []).some((line) => line.station === "bar");
    if (readyToSend.held.length) {
      setNotice("Held items stay on the check until you remove the hold.");
    } else {
      setNotice(heldDrinks ? "Sent to the kitchen. Drinks stayed on the check." : "Sent to the kitchen.");
    }
    bump();
  }

  function voidSelection() {
    const current = selectedLine();
    if (!current) {
      setSheet({
        title: "Void",
        text: "Select an item first. Sent items cannot be voided from this terminal.",
        tone: "unavailable",
      });
      return;
    }
    if (current.kind === "staged" && session) {
      setDrafts((prev) => ({
        ...prev,
        [session.id]: (prev[session.id] || []).filter((row) => row.localId !== current.line.localId),
      }));
      setSelectedKey(null);
      setNotice("Removed from the check.");
      return;
    }
    setSheet({
      title: "Void",
      text: "Sent items cannot be voided from this terminal.",
      tone: "unavailable",
    });
  }

  function noteSelection() {
    const current = selectedLine();
    if (!current) {
      setSheet({ title: "Notes", text: "Select an item to add a note.", tone: "unavailable" });
      return;
    }
    if (current.kind === "staged") {
      const line = catalogueLines.find((row) => row.itemId === current.line.itemId);
      if (!line) return;
      setComposer({
        line,
        quantity: current.line.quantity,
        modifierIds: (current.line.modifiers || []).map((modifier) => modifier.id),
        instructions: current.line.instructions,
        course: current.line.course,
        localId: current.line.localId,
      });
      return;
    }
    setSheet({
      title: "Notes",
      text: current.item.instructions
        ? `Sent note: ${current.item.instructions}`
        : "Notes on sent items stay as they were sent.",
      tone: "unavailable",
    });
  }

  function onAction(id) {
    if (id === "kitchen") {
      sendDestination("kitchen");
      return;
    }
    if (id === "bar") {
      sendDestination("bar");
      return;
    }
    if (id === "void") {
      voidSelection();
      return;
    }
    if (id === "notes") {
      noteSelection();
      return;
    }
    if (id === "print") {
      setSheet({ title: "Print", text: "Printer is not connected. Nothing was printed.", tone: "unavailable" });
      return;
    }
    if (id === "discount") {
      discountAttempt(restaurant);
      setSheet({ title: "Discount", text: "Discounts cannot be applied from this terminal. The total is unchanged.", tone: "unavailable" });
      return;
    }
    if (id === "tags") {
      setSheet({ title: "Tags", text: "Tags are unavailable.", tone: "unavailable" });
      return;
    }
    if (id === "more") {
      setSheet({ title: "More", tone: "menu" });
    }
  }

  async function requestBill() {
    if (!databaseMode || !session) return;
    const result = await devAct("openBill", session.id, revisionRef.current);
    if (result?.state) {
      revisionRef.current = result.revision ?? revisionRef.current;
      setRestaurant((prev) => ({ ...prev, state: result.state }));
    }
    setSheet(null);
    setNotice(result?.ok ? "Bill requested. The cashier opens it. No payment was captured." : noticeFor(result?.reason));
  }

  async function serveOrder() {
    if (!order) return;
    if (databaseMode) {
      const result = await devAct("markServed", order.id, revisionRef.current);
      if (result?.state) {
        revisionRef.current = result.revision ?? revisionRef.current;
        setRestaurant((prev) => ({ ...prev, state: result.state }));
      }
      setSheet(null);
      setNotice(result?.ok ? "Marked served." : noticeFor(result?.reason));
      return;
    }
    const result = markOrderServed(restaurant, order.id);
    bump();
    setSheet(null);
    setNotice(result.ok ? "Marked served." : noticeFor(result.reason));
  }

  function phaseProduct(line) {
    return {
      itemId: line.itemId,
      name: line.name,
      unitMinor: Number.isFinite(line.price) ? Math.round(line.price * 100) : null,
      available: line.unavailable !== true && line.available !== false,
      allergens: line.allergens || [],
      modifiers: (line.modifiers || []).map((modifier) => ({
        id: modifier.id,
        name: modifier.name,
        unitMinor: modifier.priceStatus === "unverified" || modifier.priceKind === "unverified" || !Number.isFinite(Number(modifier.price))
          ? null
          : Math.round(Number(modifier.price) * 100),
      })),
    };
  }

  function phaseLine(item, orderId = order?.id || null) {
    const summary = orderLineSummary(item);
    const source = orderableLines.find((line) => line.itemId === item.itemId) || orderableLines.find((line) => line.name === item.name);
    const alert = String(item.allergyAlert || "").trim();
    const note = String(item.instructions || "").trim();
    return {
      itemId: item.itemId,
      name: item.name,
      quantity: item.quantity || 1,
      unitMinor: Number.isFinite(summary.unit) ? Math.round(summary.unit * 100) : null,
      status: item.status,
      held: item.held === true,
      modifiers: item.modifiers || [],
      course: item.course || courseMap[item.id] || null,
      seat: Number.isInteger(item.seat) ? item.seat : null,
      instructions: alert && !note.toLowerCase().startsWith("allergy:")
        ? `Allergy: ${alert}${note ? `. ${note}` : ""}`.slice(0, 140)
        : note.slice(0, 140),
      orderId: item.orderId || orderId,
      allergenConflict: Boolean(alert && source?.allergens?.some((tag) => alert.toLowerCase().includes(String(tag).toLowerCase()))),
    };
  }

  function dropText(modifiers) {
    if (!modifiers?.length) return "";
    return ` Not copied: ${modifiers.map((modifier) => `${modifier.name} (${modifier.reason === "no_price" ? "no price" : "no longer on the product"})`).join(", ")}.`;
  }

  function stageRepeatLine(row) {
    const source = orderableLines.find((line) => line.itemId === row.itemId) || orderableLines.find((line) => line.name === row.name);
    const ids = (row.modifiers || []).map((modifier) => modifier.id);
    const priced = source ? stagedPrice(source, ids, row.quantity) : null;
    if (!priced || !Number.isInteger(row.unitMinor)) {
      setNotice("That product cannot be repeated.");
      return false;
    }
    if (Math.round(priced.price * 100) !== row.unitMinor * row.quantity) {
      setNotice("That product cannot be repeated at the earlier price.");
      return false;
    }
    addStaged({
      localId: nextWaiterDraftId({ branchId: draftBranchId, userId: draftUserId, sessionId: session?.id }),
      itemId: source.itemId,
      name: source.name,
      quantity: priced.quantity,
      modifiers: priced.modifiers,
      instructions: row.instructions || "",
      course: row.course || activeCourse,
      held: false,
      seat: Number.isInteger(row.seat) ? row.seat : null,
      price: priced.price,
      unitPrice: priced.price / priced.quantity,
      categorySlug: source.categorySlug || null,
      station: resolveStation(source).station,
      droppedModifiers: row.droppedModifiers || [],
    });
    return true;
  }

  function showConfirmations(confirmations) {
    if (!confirmations?.length) {
      setPriceQueue([]);
      setPriceDecision(null);
      return;
    }
    const [first, ...rest] = confirmations;
    const source = orderableLines.find((line) => line.itemId === first.itemId) || orderableLines.find((line) => line.name === first.name);
    setPriceQueue(rest);
    setPriceDecision({
      source,
      quantity: first.quantity,
      course: first.course || activeCourse,
      seat: first.seat,
      modifierIds: (first.modifiers || []).map((modifier) => modifier.id),
      droppedModifiers: first.droppedModifiers || [],
      instructions: first.instructions || "",
      previousUnit: Number.isInteger(first.previousUnitMinor) ? first.previousUnitMinor / 100 : null,
      currentUnit: Number.isInteger(first.currentUnitMinor) ? first.currentUnitMinor / 100 : source?.price,
    });
  }

  function applyRepeatPlan(plan, lead) {
    (plan.staged || []).forEach((row) => stageRepeatLine(row));
    showConfirmations(plan.confirmations);
    const dropped = dropText(plan.droppedModifiers);
    if (plan.confirmations?.length) {
      const first = plan.confirmations[0];
      const current = Number.isInteger(first.currentUnitMinor) ? first.currentUnitMinor / 100 : null;
      const previous = Number.isInteger(first.previousUnitMinor) ? first.previousUnitMinor / 100 : null;
      const stagedNote = plan.staged?.length ? " The unchanged lines are staged." : "";
      setNotice(`The current price of ${first.name} is ${current}. The earlier line was ${previous}. Choose the current price to add it. It is not sent until you send it.${stagedNote}${dropped}`);
      return;
    }
    if (!plan.staged?.length) {
      const reason = plan.skipped?.[0]?.reason;
      const text = {
        unavailable: "That product cannot be repeated. It is not available.",
        allergen_conflict: "That product was not repeated because it conflicts with the recorded allergy.",
        current_price_not_recorded: "That product cannot be repeated. The current price is not recorded.",
        held: "Held items stay on the check until you remove the hold.",
        not_eligible: "That product cannot be repeated.",
      }[reason] || plan.message || "That product cannot be repeated.";
      setNotice(`${text}${dropped}`);
      return;
    }
    setNotice(`${lead}${dropped}`);
  }

  function repeatSent(item) {
    const source = orderableLines.find((line) => line.itemId === item.itemId) || orderableLines.find((line) => line.name === item.name);
    const plan = stageOpenCheck({
      lines: [phaseLine(item)],
      products: source ? [phaseProduct(source)] : [],
    });
    applyRepeatPlan(plan, "Repeated onto the check. It is not sent until you send it.");
  }

  function repeatWholeCheck() {
    const plan = stageOpenCheck({
      lines: (order?.items || []).map((item) => phaseLine(item)),
      products: orderableLines.map(phaseProduct),
    });
    applyRepeatPlan(plan, "Repeated onto the check. It is not sent until you send it.");
  }

  function repeatEarlierVisit() {
    const guestId = session?.guestId || null;
    const priorOrders = (state.orders || []).filter((row) => {
      const other = state.sessions.find((item) => item.id === row.sessionId);
      return other && guestId && other.guestId === guestId && other.id !== session?.id;
    });
    const plan = stagePreviousVisit({
      guestId,
      priorOrderIds: priorOrders.map((row) => row.id),
      lines: priorOrders.flatMap((row) => (row.items || []).map((item) => phaseLine(item, row.id))),
      products: orderableLines.map(phaseProduct),
    });
    if (!plan.ok) {
      setPriceDecision(null);
      setPriceQueue([]);
      setNotice(plan.message || "No prior order is recorded for this guest.");
      return;
    }
    applyRepeatPlan(plan, "Repeated from the prior order. It is not sent until you send it.");
  }

  function openProduct(line) {
    if (!session || line.unavailable) return;
    setComposer({
      line,
      quantity: 1,
      modifierIds: [],
      instructions: "",
      course: activeCourse,
      held: false,
      seat: "table",
      localId: null,
    });
  }

  const openChecks = state.sessions.filter((row) => row.status === "open").map((row) => {
    const seat = state.tables.find((tableRow) => tableRow.id === row.tableId);
    const checkOrder = orderForSession(state, row.id);
    const checkTicket = checkOrder ? ticketForOrder(state, checkOrder.id) : null;
    const checkReservation = state.reservations.find((item) => item.id === row.reservationId);
    return { session: row, seat, order: checkOrder, ticket: checkTicket, reservation: checkReservation };
  });

  const picked = state.tables.find((row) => row.id === pickedId) || null;
  const pickedSession = picked ? openSessionForTable(state, picked.id) : null;
  const statusWord = !ticket || ticket.status === "queued" ? "ACTIVE" : kitchenLabel(ticket).toUpperCase();

  if (pilotClosed) {
    return (
      <main data-testid="pilot-closed" style={{ minHeight: "100vh", background: "#0a0908", color: "#f9f9f7", fontFamily: "system-ui, sans-serif", padding: 24 }}>
        <p>TEST MODE — NOT LIVE RESTAURANT OPERATIONS</p>
        <h1>Restaurant Pilot Mode is off</h1>
        <p>This session is closed. Guest ordering and guest payments stay off.</p>
      </main>
    );
  }

  if (databaseMode && !devSession && hostedAuth) {
    return (
      <form className="pos pos-gate" data-testid="waiter-pos" onSubmit={async (event) => {
        event.preventDefault();
        const result = await devState();
        if (result?.reason === "pilot_disabled") {
          setPilotClosed(true);
          return;
        }
        if (!result?.state) {
          setNotice(result?.reason === "sign_in_required"
            ? "Sign in to NAC OS first. The waiter does not use a separate password."
            : "The restaurant service did not respond. Open tables are unavailable.");
          return;
        }
        setServiceLoaded(true);
        setDevSession({ ok: true, role: result.role, email: result.email });
        setRestaurant((prev) => ({ ...prev, state: result.state }));
      }}>
        <p>TEST MODE — NOT LIVE RESTAURANT OPERATIONS</p>
        <h1>NAC Waiter</h1>
        <p>Uses the NAC OS session already on this device.</p>
        <button type="submit" className="pos-primary">Continue</button>
      </form>
    );
  }

  if (databaseMode && !devSession && !hostedAuth && localDemoBrowser()) {
    return (
      <main className="pos pos-gate" data-testid="waiter-pos">
        <h1>NAC Waiter</h1>
        <p>{devToken()
          ? "Opening the saved demo session."
          : "Signing in as the Khobar waiter. No password is used on this computer."}</p>
      </main>
    );
  }

  if (databaseMode && !devSession) {
    return (
      <form
        className="pos pos-gate"
        data-testid="waiter-pos"
        onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const email = String(data.get("staff") || "");
          const password = String(data.get("password") || "");
          setSigningIn(true);
          let result = null;
          try {
            result = await devLogin(email, password, email.split(".")[0]);
          } finally {
            setSigningIn(false);
          }
          if (!result?.ok) {
            setNotice(noticeFor(result?.reason || "sign_in_failed"));
            return;
          }
          setDevToken(result.token);
          setDevSession(result);
          setNotice("Signed in to the local development database.");
        }}
      >
        <h1>NAC Waiter</h1>
        <p>Synthetic staff only. This password is not a production credential.</p>
        {notice ? <p role="status">{notice}</p> : null}
        <label>
          Staff
          <select name="staff" aria-label="Development staff" defaultValue="waiter.khobar@nac.test">
            <option value="waiter.khobar@nac.test">Waiter Khobar</option>
            <option value="host.khobar@nac.test">Host Khobar</option>
            <option value="kitchen.khobar@nac.test">Kitchen Khobar</option>
            <option value="cashier.khobar@nac.test">Cashier Khobar</option>
          </select>
        </label>
        <label>
          Password
          <input name="password" type="password" autoComplete="current-password" />
        </label>
        <button type="submit" className="pos-primary" disabled={signingIn} aria-busy={signingIn}>{signingIn ? "Signing in…" : "Sign in"}</button>
      </form>
    );
  }

  return (
    <div
      className="pos"
      data-testid="waiter-pos"
      data-revision={state.revision}
      data-sessions={state.sessions.filter((row) => row.status === "open").length}
      data-session={session?.id || ""}
      data-order={order?.id || ""}
      data-ticket={ticket?.id || ""}
    >
      <p className="pos-notice" role="status">TEST MODE — NOT LIVE RESTAURANT OPERATIONS</p>
      {notice ? <p className="pos-notice" role="status">{notice}</p> : null}
      {priceDecision ? (
        <button type="button" onClick={() => {
          const priced = stagedPrice(priceDecision.source, priceDecision.modifierIds || [], priceDecision.quantity);
          const currentMinor = Number.isFinite(priceDecision.currentUnit) ? Math.round(priceDecision.currentUnit * 100) : null;
          if (!priced || !Number.isInteger(currentMinor) || Math.round(priced.price * 100) !== currentMinor * priced.quantity) {
            setNotice("That product cannot be added at the current price.");
            return;
          }
          addStaged({
            localId: nextWaiterDraftId({ branchId: draftBranchId, userId: draftUserId, sessionId: session?.id }),
            itemId: priceDecision.source.itemId,
            name: priceDecision.source.name,
            quantity: priced.quantity,
            modifiers: priced.modifiers,
            instructions: priceDecision.instructions || "",
            course: priceDecision.course,
            held: false,
            seat: Number.isInteger(priceDecision.seat) ? priceDecision.seat : null,
            price: priced.price,
            unitPrice: priced.price / priced.quantity,
            categorySlug: priceDecision.source.categorySlug || null,
            station: resolveStation(priceDecision.source).station,
            droppedModifiers: priceDecision.droppedModifiers || [],
          });
          const [next, ...rest] = priceQueue;
          setPriceQueue(rest);
          setPriceDecision(next ? {
            ...priceDecision,
            source: orderableLines.find((line) => line.itemId === next.itemId) || orderableLines.find((line) => line.name === next.name),
            quantity: next.quantity,
            course: next.course,
            seat: next.seat,
            modifierIds: (next.modifiers || []).map((modifier) => modifier.id),
            droppedModifiers: next.droppedModifiers || [],
            instructions: next.instructions || "",
            previousUnit: Number.isInteger(next.previousUnitMinor) ? next.previousUnitMinor / 100 : null,
            currentUnit: Number.isInteger(next.currentUnitMinor) ? next.currentUnitMinor / 100 : null,
          } : null);
          setNotice("Added at the current price. It is not sent until you send it.");
        }}>Add at the current price</button>
      ) : null}
      <div className="pos-body">
        {view === "home" && (
          <section className="pos-home" aria-label="Home">
            <p className="pos-brand">NAC</p>
            <h1>Khobar</h1>
            <p className="pos-quiet">{!serviceLoaded && databaseMode ? "Open tables are unavailable until the restaurant service responds." : openChecks.length === 0 ? "No open tables." : `${openChecks.length} open ${openChecks.length === 1 ? "table" : "tables"}.`}</p>
            {openChecks.filter((check) => check.seat).map((check) => (
              <button key={check.session.id} type="button" className="pos-check" onClick={() => openOrder(check.seat.id)}>
                <span>
                  <b>Table {check.seat.label}</b>
                  <small>{guestName(state, check.session.guestId)} · {kitchenLabel(check.ticket)}</small>
                </span>
                <span>{posMoney(checkTotal(check.order?.items, drafts[check.session.id] || []))}</span>
              </button>
            ))}
          </section>
        )}

        {view === "orders" && (
          <section className="pos-orders" aria-label="Orders">
            <h1>Orders</h1>
            {openChecks.length === 0 && <p className="pos-quiet">No open orders.</p>}
            {openChecks.filter((check) => check.seat).map((check) => (
              <button key={check.session.id} type="button" className="pos-check" onClick={() => openOrder(check.seat.id)}>
                <span>
                  <b>Table {check.seat.label}</b>
                  <small>
                    {guestName(state, check.session.guestId)}
                    {" · "}
                    {check.order?.items.length || 0} sent
                    {(drafts[check.session.id] || []).length ? ` · ${(drafts[check.session.id] || []).length} not sent` : ""}
                    {" · "}
                    {kitchenLabel(check.ticket)}
                  </small>
                </span>
                <span>{posMoney(checkTotal(check.order?.items, drafts[check.session.id] || []))}</span>
              </button>
            ))}
          </section>
        )}

        {view === "tables" && (
          <section className="pos-tables" aria-label="Tables">
            <header className="pos-topbar">
              <button type="button" className="pos-text" onClick={() => setView("home")}>Back</button>
              <h1>Tables</h1>
              {databaseMode ? (
                <button type="button" className="pos-text" onClick={async () => {
                  await devLogout();
                  setDevToken("");
                  setDevSession(null);
                  setRestaurant((prev) => ({ ...prev, state: emptyServiceState() }));
                }}>Sign out</button>
              ) : <span />}
            </header>
            <div className="pos-floor" data-zone={zoneId}>
              {placeTables(state.tables.filter((row) => row.floorId === zoneId && row.active !== false && !row.removed)).map(({ table: seat, left, top }) => {
                const tone = tableTone(seat.status);
                const seated = reservationByTable(state, seat.id);
                const openSeat = openSessionForTable(state, seat.id);
                const guest = seated ? guestName(state, seated.guestId) : "";
                const elapsed = openSeat ? elapsedLabel(seatingMap[openSeat.id], clock) : null;
                const timeText = tone === "dining" ? (elapsed || "Time not recorded") : "";
                const label = [`Table ${seat.label}`, TONE_WORD[tone], seatCaption(seat), guest, timeText].filter(Boolean).join(", ");
                return (
                  <button
                    key={seat.id}
                    type="button"
                    className="pos-table"
                    style={{ left: `${left}%`, top: `${top}%` }}
                    data-tone={tone}
                    data-table={seat.id}
                    aria-pressed={pickedId === seat.id}
                    aria-label={label}
                    onClick={() => chooseTable(seat)}
                  >
                    <strong>Table {seat.label}</strong>
                    <span className="pos-tone">{TONE_WORD[tone]}</span>
                    {guest ? <em>{guest}</em> : <em />}
                    <small>{timeText || seatCaption(seat)}</small>
                  </button>
                );
              })}
              {state.tables.filter((row) => row.floorId === zoneId && row.active !== false && !row.removed).length === 0 && (
                <p className="pos-empty">No tables in this area.</p>
              )}
              {picked && (
                <div className="pos-float">
                  <button type="button" onClick={() => startFromTable(picked)}>
                    {pickedSession ? "Open order" : "Start order"}
                  </button>
                </div>
              )}
            </div>
            <div className="pos-areas" role="tablist" aria-label="Areas">
              {state.floors.map((floor) => (
                <button
                  key={floor.id}
                  type="button"
                  role="tab"
                  aria-selected={zoneId === floor.id}
                  onClick={() => { setZoneId(floor.id); setPickedId(null); }}
                >
                  {floor.name}
                </button>
              ))}
            </div>
          </section>
        )}

        {view === "order" && (
          <section className="pos-order" aria-label="Order" data-testid="pos-order">
            {!session && (
              <div className="pos-home">
                <h1>No open order</h1>
                <button type="button" className="pos-primary" onClick={() => setView("tables")}>Choose a table</button>
              </div>
            )}
            {session && (
              <>
                <button type="button" className="pos-checkbar" onClick={() => setTicketOpen(true)}>
                  <span>Table {table.label}</span>
                  <span>{posMoney(total)}</span>
                </button>
                <div className="pos-order-grid">
                  <aside className={`pos-ticket${ticketOpen ? " is-open" : ""}`} aria-label="Check">
                    <div className="pos-ticket-top">
                      <span className="pos-covers">{covers == null ? "—" : covers}</span>
                      <span className="pos-active">{order?.items?.length ? statusWord : "ACTIVE"}</span>
                      {ticketOpen && (
                        <button type="button" className="pos-text" onClick={() => setTicketOpen(false)}>Close</button>
                      )}
                    </div>
                    <div className="pos-dine">
                      <p>
                        <strong>Dine in (Table {table.label})</strong>
                      </p>
                      <button
                        type="button"
                        className="pos-guest"
                        onClick={() => setSheet({
                          title: "Guest",
                          text: [
                            `${guestName(state, session.guestId)} is already seated. The name cannot be changed from this terminal.`,
                            state.guests?.find((guest) => guest.id === session.guestId)?.allergies
                              ? `Recorded allergy: ${state.guests.find((guest) => guest.id === session.guestId).allergies}.`
                              : "No allergy is recorded on this profile.",
                            state.guests?.find((guest) => guest.id === session.guestId)?.dietary
                              ? `Dietary: ${state.guests.find((guest) => guest.id === session.guestId).dietary}.`
                              : null,
                          ].filter(Boolean).join(" "),
                          tone: "unavailable",
                        })}
                      >
                        {guestName(state, session.guestId)}
                      </button>
                    </div>
                    <ul className="pos-lines">
                      {staged.map((line) => (
                        <li key={line.localId} className="pos-line-row">
                          <button
                            type="button"
                            className="pos-line"
                            aria-pressed={selectedKey === `staged:${line.localId}`}
                            onClick={() => setSelectedKey(`staged:${line.localId}`)}
                          >
                            <span>
                              <b>{line.quantity} × {line.name}</b>
                              <small>{posMoney(unitPriceOf(line))} each</small>
                              {(line.modifiers || []).map((modifier) => <small key={modifier.id}>+ {modifier.name}</small>)}
                              {(line.droppedModifiers || []).map((modifier) => (
                                <small key={`dropped-${modifier.id}`}>Not copied: {modifier.name}. {modifier.reason === "no_price" ? "It has no price." : "It is no longer on the product."}</small>
                              ))}
                              {line.instructions ? <small>{line.instructions}</small> : null}
                              <span className="pos-course-pill">{line.course}{line.held ? " · Held" : ""}{line.seat ? ` · Seat ${line.seat}` : ""}</span>
                              <span className="pos-unsent">{stationLabel(line.station)} · Not sent</span>
                            </span>
                            <span className="pos-price">{posMoney(line.price)}</span>
                          </button>
                          <span className="pos-line-edit">
                            <button type="button" aria-label={`Edit ${line.name}`} onClick={() => editStaged(line)}>Edit</button>
                            <button type="button" aria-label={`Remove ${line.name}`} onClick={() => removeStaged(line.localId)}>Remove</button>
                          </span>
                        </li>
                      ))}
                      {(order?.items || []).map((item) => (
                        <li key={item.id} className="pos-line-row">
                          <button
                            type="button"
                            className="pos-line"
                            aria-pressed={selectedKey === `sent:${item.id}`}
                            onClick={() => setSelectedKey(`sent:${item.id}`)}
                          >
                            <span>
                              <b>{item.quantity} × {item.name}</b>
                              {(() => {
                                const summary = orderLineSummary(item);
                                return (
                                  <>
                                    <small>{posMoney(summary.unit)} each</small>
                                    {summary.preparations.map((modifier) => <small key={modifier.id}>Preparation: {modifier.name}</small>)}
                                    {summary.addons.map((modifier) => <small key={modifier.id}>Add-on: {modifier.name} (+{posMoney(modifier.amount)} per item)</small>)}
                                    {summary.instructions ? <small>Special instructions: <span>{summary.instructions}</span></small> : null}
                                    {item.priceProvenance === "reconstructed" ? <small>{item.priceLimitation}</small> : null}
                                    {item.allergyAlert ? <small>Allergy: {item.allergyAlert}</small> : null}
                                  </>
                                );
                              })()}
                              {courseMap[item.id] ? <span className="pos-course-pill">{courseMap[item.id]}</span> : null}
                              <span className="pos-sent">{item.billId && state.bills?.some((bill) => bill.id === item.billId && bill.finalizedAt) ? "Paid" : "Outstanding"} · {item.routing === "unassigned"
                                ? "Pending Routing"
                                : `${item.stationName || stationLabel(item.station)} · ${kitchenLabel(ticket, item.status)}`}</span>
                            </span>
                            <span className="pos-price">{posMoney(orderLineSummary(item).total)}</span>
                          </button>
                          <span className="pos-line-edit">
                            <button type="button" onClick={() => repeatSent(item)}>Repeat</button>
                          </span>
                        </li>
                      ))}
                      {staged.length === 0 && (order?.items.length || 0) === 0 && (
                        <li className="pos-quiet" style={{ padding: "12px 4px" }}>No items yet.</li>
                      )}
                    </ul>
                    <div className="pos-course-row">
                      <button type="button" onClick={repeatWholeCheck}>Repeat check</button>
                      <button type="button" onClick={repeatEarlierVisit}>Previous visit</button>
                      <button type="button" onClick={() => setShowCourses((value) => !value)}>Add course</button>
                      {showCourses && COURSES.map((course) => (
                        <button
                          key={course}
                          type="button"
                          className="pos-chip"
                          aria-pressed={activeCourse === course}
                          onClick={() => {
                            setActiveCourse(course);
                            if (selectedKey?.startsWith("staged:") && session) {
                              const localId = selectedKey.slice(7);
                              setDrafts((prev) => ({
                                ...prev,
                                [session.id]: (prev[session.id] || []).map((row) => (
                                  row.localId === localId ? { ...row, course } : row
                                )),
                              }));
                            }
                          }}
                        >
                          {course}
                        </button>
                      ))}
                    </div>
                    <div className="pos-tax-row">
                      <span>Subtotal</span>
                      <span>{posMoney(total)}</span>
                    </div>
                    <div className="pos-tax-row">
                      <span>Tax</span>
                      <span>Not on this check</span>
                    </div>
                    <div className="pos-grand" data-testid="pos-total">
                      <span>Total</span>
                      <span>{posMoney(total)}</span>
                    </div>
                  </aside>
                  <div className="pos-menu">
                    <div className="pos-actions" aria-label="Order actions">
                      {ACTIONS.map((action) => (
                        <button key={action.id} type="button" className="pos-action" disabled={sendBusy} aria-busy={sendBusy} onClick={() => onAction(action.id)}>
                          <Icon d={ICONS[action.icon]} />
                          {action.label}
                        </button>
                      ))}
                    </div>
                    {favorites.length > 0 && (
                      <div className="pos-cats" role="group" aria-label="Favorite products">
                        {orderableLines.filter((line) => favorites.includes(line.itemId)).map((line) => (
                          <button key={line.itemId} type="button" disabled={line.unavailable === true} onClick={() => openProduct(line)}>{line.name}</button>
                        ))}
                      </div>
                    )}
                    <form className="pos-search" role="search" onSubmit={(event) => event.preventDefault()}>
                      <label>
                        <span className="pos-sr">Search products</span>
                        <input
                          value={query}
                          placeholder="Search products"
                          autoComplete="off"
                          onChange={(event) => setQuery(event.target.value)}
                        />
                      </label>
                    </form>
                    <div className="pos-cats" aria-label="Menu categories">
                      {groups.map((row) => (
                        <button
                          key={row.id}
                          type="button"
                          aria-pressed={category?.id === row.id}
                          onClick={() => { setCategoryId(row.id); setSectionId(null); setQuery(""); }}
                        >
                          {row.name}
                        </button>
                      ))}
                    </div>
                    <div className="pos-menu-scroll">
                      {!needle && results.length > 0 && (
                        <div className="pos-tiles">
                          <p className="pos-quiet">Recent on this check</p>
                          {results.map((line) => (
                            <ProductButton key={`recent-${line.itemId}`} line={line} onOpen={openProduct} />
                          ))}
                        </div>
                      )}
                      {needle ? (
                        <div className="pos-tiles">
                          {results.length === 0 && <p className="pos-quiet">No matching products.</p>}
                          {results.map((line) => (
                            <ProductButton key={line.itemId} line={line} onOpen={openProduct} />
                          ))}
                        </div>
                      ) : section ? (
                        <>
                          <button type="button" className="pos-back" onClick={() => setSectionId(null)}>
                            {category.name}
                          </button>
                          <div className="pos-tiles" style={{ marginTop: 10 }}>
                            {section.items.map((line) => (
                              <ProductButton key={line.itemId} line={line} onOpen={openProduct} />
                            ))}
                          </div>
                        </>
                      ) : (
                        <div className="pos-tiles">
                          {(category?.sections || []).map((row) => (
                            <button key={row.id} type="button" className="pos-tile" onClick={() => setSectionId(row.id)}>
                              <Photo src={row.image} label={row.name} />
                              <b>{row.name}</b>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </section>
        )}
      </div>

      <nav className="pos-nav" aria-label="Waiter">
        {NAV.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-current={view === item.id ? "page" : undefined}
            onClick={() => {
              if (item.id === "new") {
                setView("tables");
                setPickedId(null);
                setNotice("Choose a free table.");
                return;
              }
              setView(item.id);
              setNotice("");
            }}
          >
            <Icon d={ICONS[item.icon]} />
            {item.label}
          </button>
        ))}
      </nav>

      {keypad && (
        <div className="pos-backdrop" onMouseDown={() => setKeypad(null)}>
          <div
            className="pos-keypad"
            role="dialog"
            aria-modal="true"
            aria-label="Number of guests"
            data-testid="guest-keypad"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <h2>Number of guests</h2>
            <p className="pos-count">{keypad.digits}</p>
            <div className="pos-keys">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", ""].map((key) => (
                key ? (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setKeypad((current) => ({
                      ...current,
                      digits: key === "C" ? "0" : pushDigit(current.digits, key),
                    }))}
                  >
                    {key}
                  </button>
                ) : <span key="blank" />
              ))}
            </div>
            <label className="pos-name">
              Guest name
              <input
                value={keypad.name}
                onChange={(event) => setKeypad((current) => ({ ...current, name: event.target.value }))}
              />
            </label>
            <div className="pos-key-actions">
              <button type="button" className="pos-cancel" onClick={() => setKeypad(null)}>Cancel</button>
              <button
                type="button"
                disabled={keypad.digits === "0"}
                onClick={() => finishOpen(keypad.tableId, Number(keypad.digits), keypad.name)}
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {composer && (
        <Backdrop label={composer.line.name} onClose={() => setComposer(null)}>
          <div>
            <h2>{composer.line.name}</h2>
            {composer.line.description ? <p className="pos-quiet">{composer.line.description}</p> : null}
            <p className="pos-quiet" style={{ textAlign: "center" }}>{posMoney(stagedPrice(composer.line, composer.modifierIds, composer.quantity)?.price)}</p>
            {(() => {
              const groups = new Map();
              (composer.line.modifiers || []).forEach((modifier) => {
                const id = modifier.groupId || (modifier.required ? "required" : "addons");
                if (!groups.has(id)) {
                  groups.set(id, {
                    id,
                    name: modifier.groupName || (modifier.required ? "Preparation" : "Add-ons"),
                    max: Number.isFinite(modifier.max) ? modifier.max : 1,
                    options: [],
                  });
                }
                groups.get(id).options.push(modifier);
              });
              return [...groups.values()].map((group) => (
                <fieldset className="pos-mods" key={group.id}>
                  <legend>{group.name}</legend>
                  {group.options.map((modifier) => {
                    const on = composer.modifierIds.includes(modifier.id);
                    const priceLabel = modifier.priceStatus === "unverified"
                      ? "Price pending approval"
                      : modifier.priceKind === "instruction"
                        ? ""
                        : (modifier.price ? ` · ${posMoney(modifier.price)}` : "");
                    return (
                      <button
                        key={modifier.id}
                        type="button"
                        className="pos-chip"
                        aria-pressed={on}
                        onClick={() => setComposer((current) => {
                          const sameGroup = current.line.modifiers
                            .filter((row) => (row.groupId || (row.required ? "required" : "addons")) === group.id)
                            .map((row) => row.id);
                          if (group.max === 1) {
                            const kept = current.modifierIds.filter((id) => !sameGroup.includes(id));
                            return { ...current, modifierIds: on ? kept : [...kept, modifier.id] };
                          }
                          return {
                            ...current,
                            modifierIds: on
                              ? current.modifierIds.filter((id) => id !== modifier.id)
                              : [...current.modifierIds, modifier.id],
                          };
                        })}
                      >
                        {modifier.name}{priceLabel ? ` · ${priceLabel.replace(/^ · /, "")}` : ""}
                      </button>
                    );
                  })}
                </fieldset>
              ));
            })()}
            <div className="pos-step" aria-label="Quantity">
              <button type="button" aria-label="Decrease quantity" onClick={() => setComposer((current) => ({ ...current, quantity: Math.max(1, current.quantity - 1) }))}>−</button>
              <strong>{composer.quantity}</strong>
              <button type="button" aria-label="Increase quantity" onClick={() => setComposer((current) => ({ ...current, quantity: Math.min(99, current.quantity + 1) }))}>+</button>
            </div>
            <label className="pos-name">
              Allergy for this item
              <input value={composer.allergy || ""} onChange={(event) => setComposer((current) => ({ ...current, allergy: event.target.value.slice(0, 40) }))} />
            </label>
            <label className="pos-name">
              Item note
              <textarea
                rows={2}
                maxLength={140}
                value={composer.instructions}
                onChange={(event) => setComposer((current) => ({ ...current, instructions: event.target.value }))}
              />
            </label>
            <div className="pos-course-row">
              <button type="button" className="pos-chip" aria-pressed={composer.seat === "table" || !composer.seat} onClick={() => setComposer((current) => ({ ...current, seat: "table" }))}>Whole table</button>
              {Array.from({ length: Number.isInteger(covers) ? covers : 0 }, (_, index) => (
                <button key={index + 1} type="button" className="pos-chip" aria-pressed={composer.seat === index + 1} onClick={() => setComposer((current) => ({ ...current, seat: index + 1 }))}>Seat {index + 1}</button>
              ))}
              <button type="button" className="pos-chip" aria-pressed={composer.held === true} onClick={() => setComposer((current) => ({ ...current, held: !current.held }))}>Hold</button>
              {COURSES.map((course) => (
                <button
                  key={course}
                  type="button"
                  className="pos-chip"
                  aria-pressed={composer.course === course}
                  onClick={() => setComposer((current) => ({ ...current, course }))}
                >
                  {course}
                </button>
              ))}
            </div>
            {databaseMode && (
              <button type="button" onClick={async () => {
                const result = await devIntelligence({ action: "toggleFavorite", itemId: composer.line.itemId });
                if (result?.ok) setFavorites(result.itemIds || []);
              }}>{favorites.includes(composer.line.itemId) ? "Remove favorite" : "Save favorite"}</button>
            )}
            {pairings.filter((row) => row.from_name === composer.line.name).map((row) => (
              <p key={`${row.to_name}-${row.evidence}`}>Suggestion: {row.to_name}. {row.evidence === "manager_configured" ? "Configured by a manager." : `Recorded ${row.support_count} times.`} Not added.</p>
            ))}
            <div className="pos-composer-actions">
              <button type="button" className="pos-cancel" onClick={() => setComposer(null)}>Cancel</button>
              <button type="button" onClick={commitComposer}>{composer.localId ? "Update item" : "Add to order"}</button>
            </div>
          </div>
        </Backdrop>
      )}

      {sheet && (
        <Backdrop label={sheet.title} onClose={() => setSheet(null)}>
          {sheet.tone === "unavailable" && <p className="pos-unavailable">Unavailable</p>}
          <h2>{sheet.title}</h2>
          {sheet.text ? <p>{sheet.text}</p> : null}
          {sheet.tone === "menu" && (
            <>
              <p className="pos-quiet">Payment is taken at the cashier.</p>
              <button type="button" className="pos-primary" onClick={serveOrder} disabled={ticket?.status !== "ready"}>
                Mark served
              </button>
              {databaseMode && (
                <button type="button" onClick={requestBill} disabled={!session}>Request bill</button>
              )}
              {ticket?.status !== "ready" && <p className="pos-quiet">The kitchen marks the ticket ready before it can be served.</p>}
            </>
          )}
          <div className="pos-sheet-actions pos-close-only">
            <button type="button" onClick={() => setSheet(null)}>Close</button>
          </div>
        </Backdrop>
      )}
    </div>
  );
}

function ProductButton({ line, onOpen }) {
  return (
    <button type="button" className="pos-product" disabled={line.unavailable} onClick={() => onOpen(line)}>
      <Photo src={line.image} label={line.name} />
      <b>{line.name}</b>
      <small>{line.unavailable ? "Out of stock" : (line.portionLabel || posMoney(line.price))}</small>
    </button>
  );
}
