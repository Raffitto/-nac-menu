import "../../staff.css";
import React, { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { assertSingleServiceIdentity, openSimulatedService, operationalStatus, performServiceAction, serviceSummary } from "../contracts";
import { loadServiceSnapshot, saveServiceSnapshot } from "../model";
import CashierWorkspace from "./CashierWorkspace";
import ManagerDashboard from "./ManagerDashboard";
import HostWorkspace from "./HostWorkspace";
import KitchenWorkspace from "./KitchenWorkspace";
import WaiterWorkspace from "./WaiterWorkspace";
import {
  BRANCHES,
  buildOrderMenu,
  emptyScreen,
  mappedReasonText,
  reasonText,
} from "./serviceShared";
import { defaultLayoutDocument, loadLayoutDocument } from "./layoutDocument";
import DrawnCheck, { confirmationDrawn } from "./DrawnCheck";
import LayoutEditor from "./LayoutEditor";
import { startAuthentication, startRegistration } from "@simplewebauthn/browser";
import { devAct, devJson, devListen, devLogin, devDemoLogin, devPinLogin, devPinPadLogin, devPinSync, devPinBind, devManagerAct, devState, devToken, setDevToken, setRestaurantBranch } from "../devApi/client";
import { localDemoAccount, localDemoBrowser } from "../localDemoAccess";
import { createRestaurantSync, restaurantSyncIntervalMs } from "../devApi/sync";
import { subscribeServiceRealtime } from "../devApi/realtime";
import { applyServicePatch, dropPendingServiceRows, optimisticServicePatch } from "./servicePatch";
import { applyLocalDiscount } from "./staffDiscount";
import { usesHostedRestaurantAuth } from "../devApi/endpoint";
import { demoBannerPrefix, isRestaurantDemo } from "../demoMode";
import { nacStagingEnabled, pinPadHostAllowed, STAGING_LABEL } from "../stagingMode";
import PinPad from "./StaffPinPad";
import { idleLocked } from "./pinPad";
import ManagementEvidence from "../workspace/ManagementEvidence";
import RunnerWorkspace from "../workspace/RunnerWorkspace";
import { defaultWorkspace, workspaceGroups, workspacesForSession } from "../workspace/navigation";
import { flushWaiterQueue, paymentMustNotQueue, queueInterruptedOrder } from "../offline/waiterQueue";
import "./service.css";

const PIN_DEVICE_KEY = "nac-pin-device";
const FLOOR_APPEARANCE_KEY = "nac-floor-appearance";

function readFloorAppearance() {
  if (typeof localStorage === "undefined") return "light";
  return localStorage.getItem(FLOOR_APPEARANCE_KEY) === "dark" ? "dark" : "light";
}

function staffPinPadOn() {
  if (typeof window === "undefined") return false;
  // Jest can open the pad with this flag. A browser build ignores it.
  if (process.env.NODE_ENV === "test") return window.__NAC_PIN_PAD_TEST__ === true;
  return pinPadHostAllowed(window.location.hostname);
}

function readPinDevice() {
  if (typeof localStorage === "undefined") return "";
  return localStorage.getItem(PIN_DEVICE_KEY) || "";
}

const PIN_ACTIVITY_KEY = "nac-pin-activity";
const PIN_BIND_KEY = "nac-pin-bind-attempt";

function readPinActivity() {
  if (typeof sessionStorage === "undefined") return 0;
  const value = Number(sessionStorage.getItem(PIN_ACTIVITY_KEY));
  return Number.isFinite(value) ? value : 0;
}

function writePinActivity(at) {
  if (typeof sessionStorage === "undefined") return;
  sessionStorage.setItem(PIN_ACTIVITY_KEY, String(at));
}

let bindAttemptKey = "";

function bindAttempt() {
  try { localStorage.removeItem(PIN_BIND_KEY); } catch { /* A reload must not reuse the last attempt. */ }
  if (!bindAttemptKey) bindAttemptKey = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return bindAttemptKey;
}

const ROLES = [
  { id: "host", label: "Host", hint: "Book guests, seat tables, and keep the door list." },
  { id: "waiter", label: "Waiter", hint: "Open the table, send the order, and mark food served." },
  { id: "kitchen", label: "Kitchen", hint: "Move the ticket from new to ready." },
  { id: "cashier", label: "Cashier", hint: "Open the bill and close the table. A payment is not captured." },
  { id: "manager", label: "Manager", hint: "Publish the floor. Occupied tables stay in service. Payments are not captured." },
];

function developmentStorage(override) {
  if (override) return override;
  if (process.env.NODE_ENV === "test" || typeof window === "undefined") return null;
  return window.localStorage;
}

function emptyDbState() {
  return {
    developmentDatabase: true,
    branchId: "khobar",
    revision: 0,
    floors: [],
    tables: [],
    guests: [],
    reservations: [],
    sessions: [],
    orders: [],
    tickets: [],
    bills: [],
    payments: [],
    visits: [],
    waitlist: [],
    layouts: [],
  };
}

export default function ServiceShell({
  catalogue = null,
  menu = null,
  menuForBranch = null,
  now = null,
  storage = null,
  liveClock = process.env.NODE_ENV !== "test",
  databaseMode = false,
  platformAuth = false,
}) {
  const [branchId, setBranchId] = useState("khobar");
  const [restaurant, setRestaurant] = useState(() => {
    if (databaseMode) return { state: emptyDbState(), menu };
    const active = developmentStorage(storage);
    const loaded = active ? loadServiceSnapshot(active, "khobar", { menu }) : null;
    return loaded?.ok ? loaded.restaurant : openSimulatedService("khobar", { menu }).restaurant;
  });
  const hostedAuth = usesHostedRestaurantAuth() || platformAuth;
  const demoAccess = databaseMode && !hostedAuth && localDemoBrowser();
  const [role, setRole] = useState(() => (demoAccess ? "manager" : "host"));
  const [workspace, setWorkspace] = useState(() => defaultWorkspace(demoAccess ? "manager" : "host"));
  const [deskOpen, setDeskOpen] = useState(false);
  const roleRef = useRef(role);
  const [screen, setScreen] = useState(emptyScreen);
  const [banner, setBanner] = useState(() => {
    if (demoAccess) return devToken() ? "Opening the saved demo session." : "Signing in as the Khobar manager.";
    if (databaseMode && process.env.REACT_APP_RESTAURANT_MAIN_SITE === "1") {
      return "Development/test mode. No payment is captured.";
    }
    return databaseMode ? "Staging test database. Payments are not captured." : operationalStatus(restaurant.state);
  });
  const [revision, setRevision] = useState(0);
  const [currentTime, setCurrentTime] = useState(() => now ?? Date.now());
  const [access, setAccess] = useState("host");
  const [editing, setEditing] = useState(false);
  const [devEmail, setDevEmail] = useState("host.khobar@nac.test");
  const [devPassword, setDevPassword] = useState("");
  const [devSession, setDevSession] = useState(null);
  const pinPadOn = staffPinPadOn();
  const [appearance, setAppearance] = useState(readFloorAppearance);
  const [pinLocked, setPinLocked] = useState(() => {
    if (!staffPinPadOn() || !devToken()) return staffPinPadOn();
    return idleLocked(readPinActivity(), Date.now());
  });
  const [pinBind, setPinBind] = useState(() => !readPinDevice());
  const [pinMessage, setPinMessage] = useState("");
  const [pinShake, setPinShake] = useState(false);
  const [pinSyncing, setPinSyncing] = useState(false);
  const [pinBranch, setPinBranch] = useState("");
  const pinActivity = useRef(Date.now());
  const [pilotClosed, setPilotClosed] = useState(false);
  const [serviceLoaded, setServiceLoaded] = useState(false);
  const revisionRef = useRef(0);
  const serviceBusy = useRef(0);
  const holdSyncUntil = useRef(0);
  const serviceGeneration = useRef(0);
  const optimisticStamp = useRef(null);
  const layoutStorage = developmentStorage(storage);
  const [localLayout, setLocalLayout] = useState(() => databaseMode ? defaultLayoutDocument() : loadLayoutDocument(layoutStorage));
  // Snapshots are branch scoped and newest first. An ids-only seed uses the
  // canonical Khobar plan, never a draft left on this device.
  const layoutDoc = databaseMode
    ? (restaurant.state.layouts || []).find((row) => row.status === "published" && row.document?.layouts?.length)?.document
      || (restaurant.state.branchId === "khobar" ? localLayout : null)
    : localLayout;

  function lockPinPad() {
    setDevToken("");
    setDevSession(null);
    setPinLocked(true);
    setPinBind(false);
    setPinMessage("");
    setPinShake(false);
    if (typeof sessionStorage !== "undefined") sessionStorage.removeItem(PIN_ACTIVITY_KEY);
  }

  function toggleAppearance(event) {
    const apply = () => {
      setAppearance((current) => {
        const next = current === "dark" ? "light" : "dark";
        try { localStorage.setItem(FLOOR_APPEARANCE_KEY, next); } catch { /* Appearance still switches for this visit. */ }
        return next;
      });
    };
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (!reduce && typeof document.startViewTransition === "function") {
      const x = event?.clientX ?? 0;
      const y = event?.clientY ?? 0;
      document.documentElement.style.setProperty("--theme-x", `${x}px`);
      document.documentElement.style.setProperty("--theme-y", `${y}px`);
      document.startViewTransition(() => flushSync(apply));
      return;
    }
    apply();
  }

  useEffect(() => {
    if (!pinPadOn || pinLocked) return undefined;
    const mark = () => {
      const at = Date.now();
      pinActivity.current = at;
      writePinActivity(at);
    };
    const names = ["pointerdown", "keydown"];
    names.forEach((name) => window.addEventListener(name, mark));
    const visible = window.setInterval(() => {
      if (document.visibilityState === "visible") mark();
    }, 20000);
    const timer = window.setInterval(() => {
      if (serviceBusy.current > 0) return;
      if (document.visibilityState === "visible") return;
      if (idleLocked(pinActivity.current, Date.now())) lockPinPad();
    }, 5000);
    return () => {
      names.forEach((name) => window.removeEventListener(name, mark));
      window.clearInterval(visible);
      window.clearInterval(timer);
    };
  }, [pinPadOn, pinLocked]);

  useEffect(() => {
    if (roleRef.current === role) return;
    roleRef.current = role;
    setWorkspace(defaultWorkspace(role));
  }, [role]);

  useEffect(() => {
    const pending = window.sessionStorage.getItem("nac-unconfirmed-draft");
    if (pending) setBanner("A draft was not confirmed by the server. It was not sent as an order or a payment.");
  }, []);

  useEffect(() => {
    if (now != null) {
      setCurrentTime(now);
      return undefined;
    }
    if (!liveClock) return undefined;
    const timer = setInterval(() => setCurrentTime(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [now, liveClock]);

  useEffect(() => {
    setScreen((prev) => {
      let changed = false;
      const clocks = { ...prev.clocks };
      for (const ticket of restaurant.state.tickets) {
        const current = clocks[ticket.id];
        if (!current || current.status !== ticket.status) {
          clocks[ticket.id] = { status: ticket.status, since: Date.now() };
          changed = true;
        }
      }
      return changed ? { ...prev, clocks } : prev;
    });
  }, [restaurant, revision]);

  const orderMenu = buildOrderMenu(catalogue, restaurant.menu);
  const consumption = restaurant.state.orders.flatMap((order) => (
    order.items.map(() => ({ postsStock: false, writes: 0 }))
  ));
  const serviceRead = null;
  const demoMode = typeof window !== "undefined" && isRestaurantDemo(window.location.search, window.location.hostname);
  // Desk access Manager unlocks floor editing in local demo; production hosted auth stays grant-based.
  const isManagerGrant = ["manager", "administrator"].includes(devSession?.role);
  const servicePinSession = devSession?.audience === "service" || (pinPadOn && devSession?.audience !== "management");
  const canEditFloor = databaseMode
    ? servicePinSession
      ? false
      : hostedAuth
        ? isManagerGrant && devSession?.audience === "management" && devSession?.mfaVerified === true
        : isManagerGrant || access === "manager"
    : role === "manager" || access === "manager";
  const canManageTableStatus = databaseMode && isManagerGrant && servicePinSession;
  const identity = assertSingleServiceIdentity(restaurant.state);
  const summary = serviceSummary(restaurant.state);
  const branch = BRANCHES.find((row) => row.id === branchId);

  function dispatch(action, payload, success) {
    if (databaseMode) {
      serviceGeneration.current += 1;
      serviceBusy.current += 1;
      pinActivity.current = Date.now();
      writePinActivity(pinActivity.current);
      const preview = optimisticServicePatch(action, payload, restaurant.state);
      const stamp = preview ? {} : null;
      if (preview) {
        optimisticStamp.current = stamp;
        holdSyncUntil.current = Date.now() + 12000;
        setRestaurant((prev) => ({ ...prev, state: applyServicePatch(prev.state, preview), menu: prev.menu }));
      }
      return Promise.resolve(devAct(action, payload, revisionRef.current)).then((result) => {
        if (stamp && optimisticStamp.current === stamp && result?.ok !== true) {
          setRestaurant((prev) => ({ ...prev, state: restaurant.state, menu: prev.menu }));
          setBanner(`Not saved. ${reasonText(result?.reason || "service_unavailable")} The screen was put back.`);
        }
        if (Number.isInteger(result?.revision) || Number.isInteger(result?.state?.revision)) {
          revisionRef.current = result.revision ?? result.state?.revision ?? revisionRef.current;
          setRevision(revisionRef.current);
        }
        if (result?.state) {
          setRestaurant((prev) => ({ ...prev, state: result.state, menu: prev.menu }));
        } else if (result?.ok === true && result?.patch) {
          holdSyncUntil.current = Date.now() + 12000;
          setRestaurant((prev) => ({
            ...prev,
            state: applyServicePatch(dropPendingServiceRows(prev.state), result.patch),
            menu: prev.menu,
          }));
        } else if (result?.ok === true && action === "settleSimulatedCheck") {
          const sessionId = payload?.sessionId;
          setRestaurant((prev) => {
            const session = (prev.state.sessions || []).find((row) => row.id === sessionId);
            return {
              ...prev,
              state: {
                ...prev.state,
                sessions: (prev.state.sessions || []).map((row) => (row.id === sessionId ? { ...row, status: "closed" } : row)),
                tables: (prev.state.tables || []).map((row) => (row.sessionId === sessionId ? { ...row, status: "open", sessionId: null } : row)),
                reservations: (prev.state.reservations || []).map((row) => (
                  row.status === "seated" && (row.id === session?.reservationId || row.tableId === session?.tableId)
                    ? { ...row, status: "completed" }
                    : row
                )),
                bills: (prev.state.bills || []).map((row) => (
                  row.id === payload?.billId || row.sessionId === sessionId
                    ? { ...row, status: "paid", finalizedAt: row.finalizedAt || new Date().toISOString() }
                    : row
                )),
              },
            };
          });
        } else if (result?.ok === true && action === "setKitchenStatus") {
          const [orderId, status, station] = Array.isArray(payload) ? payload : [];
          setRestaurant((prev) => ({
            ...prev,
            state: {
              ...prev.state,
              orders: (prev.state.orders || []).map((order) => (order.id !== orderId ? order : {
                ...order,
                items: (order.items || []).map((item) => (
                  !station || item.station === station ? { ...item, status } : item
                )),
              })),
              tickets: (prev.state.tickets || []).map((ticket) => (
                ticket.orderId === orderId && (!station || ticket.station === station)
                  ? { ...ticket, status }
                  : ticket
              )),
            },
          }));
        }
        if (result?.ok && (action === "saveDraft" || action === "holdDrafts")) {
          window.sessionStorage.removeItem("nac-unconfirmed-draft");
        }
        if (result?.ok === false && (action === "saveDraft" || action === "holdDrafts")) {
          window.sessionStorage.setItem("nac-unconfirmed-draft", JSON.stringify({ action, at: new Date().toISOString() }));
        }
        if (result?.ok !== true && result?.reason === "service_unavailable") {
          if (paymentMustNotQueue(action)) {
            setBanner("Not confirmed. The payment was not queued and was not recorded.");
            return result;
          }
          if (action === "addItem" && typeof window !== "undefined") {
            const queued = queueInterruptedOrder(window.localStorage, {
              action,
              payload,
              branchId,
              tenantId: devSession?.tenantId || null,
              employeeId: devSession?.email || devSession?.employeeId || null,
              occurredAt: new Date().toISOString(),
            });
            setBanner(queued.ok
              ? "Queued on this device. The kitchen has not received it."
              : reasonText(queued.reason));
            return { ...result, queued: queued.ok === true, reason: queued.ok ? "queued_offline" : queued.reason };
          }
        }
        if (result?.ok === true && typeof window !== "undefined") {
          flushWaiterQueue(window.localStorage, {
            send: (row) => devAct(row.action, row.payload, revisionRef.current),
            authorize: (row) => {
              if (!devToken() || row.branchId !== branchId) return { ok: false, reason: "sign_in_required" };
              const sessionId = Array.isArray(row.payload) ? row.payload[0] : null;
              const open = (restaurant.state.sessions || []).some((session) => session.id === sessionId && session.status === "open");
              return open ? { ok: true } : { ok: false, reason: "session_not_open" };
            },
          }).catch(() => {});
        }
        const financial = action === "recordSimulatedPayment" || action === "settleSimulatedCheck" || action === "pay" || action === "recordRefund";
        const confirmed = result?.ok === true;
        if (result?.ok === true && action === "discountBill" && payload?.billId && !result?.state) {
          const patched = (result?.patch?.bills || []).find((row) => row.id === payload.billId);
          if (!result?.patch?.bills || !Number.isFinite(patched?.outstanding)) {
            setRestaurant((prev) => ({
              ...prev,
              state: {
                ...prev.state,
                bills: applyLocalDiscount(prev.state.bills, payload),
              },
            }));
          }
        }
        if (result?.ok === true && action === "voidItem" && payload?.itemId) {
          setRestaurant((prev) => {
            let price = 0;
            const orders = (prev.state.orders || []).map((order) => ({
              ...order,
              items: (order.items || []).map((item) => {
                if (item.id !== payload.itemId || item.status === "cancelled") return item;
                price = Number(item.price) || 0;
                return { ...item, status: "cancelled" };
              }),
            }));
            return {
              ...prev,
              state: {
                ...prev.state,
                orders,
                bills: (prev.state.bills || []).map((bill) => (
                  bill.id === payload.billId
                    ? { ...bill, outstanding: Math.max(0, Number(bill.outstanding) - price) }
                    : bill
                )),
              },
            };
          });
        }
        if (action === "stockBoard") return result;
        setBanner(confirmed
          ? (success || "Saved in the local development database.")
          : (financial
            ? `Not confirmed. ${mappedReasonText(result?.reason, "That action could not be completed. Nothing was saved.")} No payment was recorded.`
            : mappedReasonText(result?.reason, "That action could not be completed. Nothing was saved.")));
        return result;
      }).finally(() => {
        serviceBusy.current = Math.max(0, serviceBusy.current - 1);
        pinActivity.current = Date.now();
        writePinActivity(pinActivity.current);
      });
    }
    const revision = restaurant.state.revision;
    const args = Array.isArray(payload) ? [...payload, revision] : [payload, revision];
    const result = performServiceAction(restaurant, role, action, args);
    setBanner(result.ok ? (success || "Saved in this simulation only.") : reasonText(result.reason));
    setRevision((value) => value + 1);
    return result;
  }

  function managerAct(action, payload, success) {
    return devManagerAct(action, payload).then((result) => {
      if (Number.isInteger(result?.revision) || Number.isInteger(result?.state?.revision)) {
        revisionRef.current = result.revision ?? result.state?.revision ?? revisionRef.current;
        setRevision(revisionRef.current);
      }
      if (result?.state) {
        setRestaurant((prev) => ({ ...prev, state: result.state, menu: prev.menu }));
      }
      setBanner(result?.ok
        ? (success || "Manager approval saved. The cashier session was not changed.")
        : mappedReasonText(result?.reason, "That action could not be completed. Nothing was saved."));
      return result;
    });
  }

  function report(message) {
    setBanner(message);
  }

  useEffect(() => {
    if (databaseMode) return undefined;
    const active = developmentStorage(storage);
    if (!active) return undefined;
    saveServiceSnapshot(active, restaurant);
    return undefined;
  }, [restaurant, revision, storage, databaseMode]);

  useEffect(() => {
    if (!databaseMode || (!hostedAuth && !devToken())) return undefined;
    if (pinPadOn && !devToken()) return undefined;
    let stop = false;
    setRestaurantBranch(branchId);
    devState().then((data) => {
      if (stop) return;
      if (data?.reason === "sign_in_required" || data?.reason === "sign_in_failed") {
        setPilotClosed(false);
        if (!pinPadOn) setBanner("Sign in to NAC OS first. The restaurant does not use a separate password.");
        return;
      }
      if (data?.reason === "service_unavailable") {
        setPilotClosed(false);
        setBanner("The restaurant service did not respond. Counts are not shown.");
        return;
      }
      if (data?.reason === "pilot_disabled") {
        setPilotClosed(true);
        setDevSession(null);
        return;
      }
      if (!data?.state || !data.role) return;
      setServiceLoaded(true);
      if (data.state.branchId) setRestaurantBranch(data.state.branchId);
      revisionRef.current = data.revision || data.state.revision || 0;
      setRestaurant((prev) => ({ ...prev, state: data.state, menu: prev.menu }));
      setRevision(revisionRef.current);
      setDevSession({ ok: true, role: data.role, branchId: data.state.branchId, email: data.email, audience: data.audience || (pinPadOn ? "service" : undefined), mfaVerified: data.mfaVerified === true });
      setRole(data.role);
      if (demoAccess) {
        const label = ROLES.find((row) => row.id === data.role)?.label || data.role;
        setBanner(`${label} session is active.`);
      } else if (hostedAuth && !pinPadOn) {
        setBanner(process.env.REACT_APP_RESTAURANT_MAIN_SITE === "1"
          ? "Development/test mode. Signed in with the NAC OS session. Payments are not captured."
          : "Signed in with the NAC OS session.");
      } else if (pinPadOn) {
        setBanner("");
      }
      if (data.state.branchId) setBranchId(data.state.branchId);
    });
    return () => {
      stop = true;
    };
  }, [databaseMode, hostedAuth, demoAccess, branchId, pinPadOn, pinLocked]);

  useEffect(() => {
    if (!demoAccess) return undefined;
    const account = localDemoAccount("manager", "khobar");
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
      if (stop) return;
      if (!result?.ok || !result.token) {
        setBanner(mappedReasonText(result?.reason, "Sign in failed."));
        return;
      }
      setDevToken(result.token);
      setDevSession(result);
      setDevEmail(result.email || account.email);
      setRole(result.role);
      setBranchId(result.branchId || "khobar");
      setBanner("Signed in as the Khobar manager.");
    })();
    return () => {
      stop = true;
    };
  }, [demoAccess]);

  useEffect(() => {
    if (!databaseMode || !devSession) return undefined;
    let stop = false;
    let pending = false;
    let failedRead = false;
    let retry;
    // Coalesce duplicate broadcasts, but retain a trailing read if a save lands
    // during an earlier request or while a ticket write is still in flight.
    function resync() {
      if (stop) return;
      pending = true;
      clearTimeout(retry);
      retry = setTimeout(async () => {
        if (stop) return;
        await sync.request(true);
        if (pending) resync();
      }, failedRead ? 4000 : serviceBusy.current ? 200 : 80);
    }
    const sync = createRestaurantSync({
      isHidden: () => typeof document !== "undefined" && document.visibilityState === "hidden",
      pull: async () => {
        if (stop || serviceBusy.current > 0 || (!pending && Date.now() < holdSyncUntil.current)) return;
        const force = pending;
        pending = false;
        const generation = serviceGeneration.current;
        const started = Date.now();
        const data = await devState(force ? undefined : revisionRef.current || undefined);
        if (stop) return;
        if (serviceGeneration.current !== generation || pending) {
          // A discarded full read must be fetched again. A later poll that asks
          // "unchanged since revision X" would otherwise keep the stale screen.
          resync();
          return;
        }
        failedRead = data?.reason === "service_unavailable";
        if (failedRead) {
          if (force) resync();
          setBanner("The restaurant service did not respond. Shown figures were not changed.");
          return;
        }
        if (data?.reason === "pilot_disabled") {
          setPilotClosed(true);
          setDevSession(null);
          return;
        }
        if (data?.unchanged) {
          revisionRef.current = data.revision;
          return;
        }
        if (!data?.state) return;
        setServiceLoaded(true);
        setBanner((current) => (
          String(current).startsWith("The restaurant service did not respond")
            ? "Connected to the local development database."
            : current
        ));
        revisionRef.current = data.revision || data.state.revision || 0;
        setRestaurant((prev) => ({ ...prev, state: data.state, menu: prev.menu }));
        setRevision(revisionRef.current);
        if (typeof document !== "undefined") {
          document.documentElement.dataset.restaurantSyncMs = String(Date.now() - started);
        }
      },
    });
    sync.request(true);
    const timer = setInterval(() => sync.request(false), restaurantSyncIntervalMs(role));
    const stopListen = devListen(resync);
    const stopRealtime = subscribeServiceRealtime((patch) => {
      if (patch.floorChanged) {
        resync();
        if (Object.keys(patch).length === 1) return;
      }
      serviceGeneration.current += 1;
      holdSyncUntil.current = Date.now() + 12000;
      if (typeof document !== "undefined") {
        document.documentElement.dataset.realtimePatchAt = String(Date.now());
      }
      setRestaurant((prev) => ({ ...prev, state: applyServicePatch(prev.state, patch) }));
    }, { branchId, onSubscribed: resync });
    function onVisible() {
      if (document.visibilityState === "visible") resync();
    }
    function onOnline() {
      resync();
    }
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    return () => {
      stop = true;
      clearInterval(timer);
      stopListen();
      clearTimeout(retry);
      stopRealtime();
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
    };
  }, [databaseMode, devSession, role, branchId]);

  function switchBranch(next) {
    const nextMenu = menuForBranch ? menuForBranch(next) : menu;
    const active = developmentStorage(storage);
    const loaded = active ? loadServiceSnapshot(active, next, { menu: nextMenu }) : null;
    const opened = loaded?.ok ? loaded : openSimulatedService(next, { menu: nextMenu });
    if (!opened.ok) {
      setBanner(reasonText(opened.reason));
      return;
    }
    setRestaurant(opened.restaurant);
    setScreen(emptyScreen());
    setEditing(false);
    setBranchId(next);
    setRole("host");
    setRevision((value) => value + 1);
    const label = BRANCHES.find((row) => row.id === next).label;
    const restored = opened.restaurant.state.reservations.length > 0
      || opened.restaurant.state.sessions.length > 0
      || opened.restaurant.state.visits.length > 0;
    setBanner(restored
      ? operationalStatus(opened.restaurant.state)
      : `${label} simulation is empty. Nothing was written.`);
  }

  async function registerPasskey() {
    try {
      const options = await devJson("/passkey/register/options", {});
      if (options.ok === false) {
        setBanner(mappedReasonText(options.reason, "Passkey registration could not be started."));
        return;
      }
      const credential = await startRegistration({ optionsJSON: options });
      const saved = await devJson("/passkey/register/verify", { response: credential });
      setBanner(saved.ok
        ? "Passkey registered for this device. Only the public key was stored."
        : mappedReasonText(saved.reason, "Passkey registration failed."));
    } catch {
      setBanner("Passkey registration was cancelled or this browser could not create one.");
    }
  }

  async function loginWithPasskey() {
    try {
      const options = await devJson("/passkey/login/options", { email: devEmail });
      if (!options.challenge) {
        setBanner(mappedReasonText(options.reason, "Passkey sign-in is not available for that staff member."));
        return;
      }
      const credential = await startAuthentication({ optionsJSON: options });
      const result = await devJson("/passkey/login/verify", {
        email: devEmail,
        role: devEmail.startsWith("host.riyadh") ? "host" : devEmail.split(".")[0],
        response: credential,
      });
      if (!result?.ok) {
        setBanner(mappedReasonText(result?.reason, "Passkey sign-in failed."));
        return;
      }
      setDevToken(result.token);
      setDevSession(result);
      setRole(result.role);
      setBranchId(result.branchId);
      setBanner("Signed in with a passkey. No biometric template was stored.");
    } catch {
      setBanner("Passkey sign-in was cancelled or this browser has no passkey for that staff member.");
    }
  }

  async function chooseRole(next) {
    if (devSession?.audience === "service") {
      setBanner("A service PIN cannot change into another role or open management OS.");
      return;
    }
    if (hostedAuth) {
      setBanner("The restaurant role comes from the NAC staff grant.");
      return;
    }
    if (!databaseMode) {
      setRole(next);
      if (next !== "host") setEditing(false);
      return;
    }
    if (demoAccess) {
      const account = localDemoAccount(next, branchId);
      if (!account) {
        setBanner("That staff member is not a local demo account.");
        return;
      }
      const result = await devDemoLogin(account.email, account.role);
      if (!result?.ok || !result.token) {
        setBanner(mappedReasonText(result?.reason, "Sign in failed."));
        return;
      }
      setDevToken(result.token);
      setDevSession(result);
      setDevEmail(result.email || account.email);
      setRole(result.role);
      setBranchId(result.branchId || branchId);
      if (result.role !== "host") setEditing(false);
      setBanner(`${ROLES.find((row) => row.id === result.role)?.label || result.role} session is active.`);
      return;
    }
    const email = next === "host" && branchId === "riyadh"
      ? "host.riyadh@nac.test"
      : `${next}.${branchId}@nac.test`;
    // Before the first local sign-in, role buttons only prepare the staff form.
    // An empty password must not hit /login — that returns "Sign in failed".
    if (!devSession) {
      setDevEmail(email);
      setRole(next);
      if (next !== "host") setEditing(false);
      setBanner("Enter the local development password, then Sign in.");
      return;
    }
    // Role switches reuse the signed-in password. If React state was cleared
    // (HMR/remount), fall back to the password still sitting in the sign-in field.
    const password = String(devPassword || "").trim();
    if (!password) {
      // Remount/HMR can keep the token but clear the password field. Force the
      // local sign-in form so staff can switch Host/Waiter/Kitchen/Cashier/Manager.
      setDevEmail(email);
      setDevSession(null);
      setDevToken("");
      setRole(next);
      if (next !== "host") setEditing(false);
      setBanner("Enter the local development password, then Sign in.");
      return;
    }
    const result = await devLogin(email, password, next);
    if (!result?.ok) {
      setBanner(mappedReasonText(result?.reason, "Sign in failed. Use the local development password from scripts/local-restaurant/.env."));
      return;
    }
    setDevToken(result.token);
    setDevSession(result);
    setDevEmail(result.email || email);
    setRole(next);
    setBranchId(result.branchId);
    if (next !== "host") setEditing(false);
  }

  const shared = {
    restaurant,
    role,
    dispatch,
    managerAct,
    report,
    screen,
    setScreen,
    menu: orderMenu,
    currentTime,
    onRole: setRole,
    layoutStorage,
    layoutDoc,
    onEditFloor: canEditFloor && !editing ? () => setEditing(true) : null,
    reload: databaseMode ? () => devState().then((data) => {
      if (data?.state) {
        revisionRef.current = data.revision ?? data.state.revision ?? revisionRef.current;
        setRestaurant((prev) => ({ ...prev, state: data.state, menu: prev.menu }));
        setRevision(revisionRef.current);
      }
      return data;
    }) : async () => ({ ok: true, state: restaurant.state }),
  };

  async function submitStaffPin(pin) {
    const result = await devPinPadLogin({ pin, deviceSecret: readPinDevice() });
    if (result?.reason === "device_forbidden") {
      setPinBind(true);
      setPinShake(true);
      setPinMessage("This device is not registered. A manager enters their PIN once to bind it.");
      window.setTimeout(() => setPinShake(false), 450);
      return;
    }
    if (!result?.ok || result.audience !== "service") {
      setPinShake(true);
      setPinMessage(mappedReasonText(result?.reason, "That PIN was not recognized."));
      window.setTimeout(() => setPinShake(false), 450);
      return;
    }
    setDevToken(result.token);
    setDevSession(result);
    setRole(result.role);
    setBranchId(result.branchId || branchId);
    setWorkspace(defaultWorkspace(result.role));
    setPinLocked(false);
    setPinBind(false);
    setPinMessage("");
    pinActivity.current = Date.now();
    writePinActivity(pinActivity.current);
    const data = await devState();
    if (data?.state) {
      setServiceLoaded(true);
      revisionRef.current = data.revision ?? data.state.revision ?? revisionRef.current;
      setRestaurant((prev) => ({ ...prev, state: data.state, menu: prev.menu }));
      setRevision(revisionRef.current);
      setBanner("");
    }
  }

  async function bindStaffDevice(managerPin) {
    setPinSyncing(true);
    const result = await devPinBind({ managerPin, attemptKey: bindAttempt() });
    setPinSyncing(false);
    if (result?.deviceSecret && typeof localStorage !== "undefined") localStorage.setItem(PIN_DEVICE_KEY, result.deviceSecret);
    if (!result?.ok) {
      bindAttemptKey = "";
      setPinShake(true);
      setPinMessage(mappedReasonText(result?.reason, "A manager PIN is required to register this device."));
      window.setTimeout(() => setPinShake(false), 450);
      return;
    }
    setPinBind(false);
    setPinBranch("NAC Khobar");
    setPinMessage("Device registered. Enter your login PIN.");
  }

  async function syncStaffPins() {
    if (!readPinDevice()) {
      setPinBind(true);
      setPinMessage("This device is not registered. A manager enters their PIN once to bind it.");
      return;
    }
    setPinSyncing(true);
    const result = await devPinSync({ deviceSecret: readPinDevice() });
    setPinSyncing(false);
    if (result?.deviceSecret && typeof localStorage !== "undefined") localStorage.setItem(PIN_DEVICE_KEY, result.deviceSecret);
    if (!result?.ok) {
      setPinMessage(mappedReasonText(result?.reason, "Users could not be synced."));
      return;
    }
    setPinBranch(result.branchId === "khobar" ? "NAC Khobar" : (result.branchId || ""));
    setPinMessage("Users synced.");
  }

  if (pilotClosed) {
    return (
      <main data-testid="pilot-closed" style={{ minHeight: "100vh", background: "#0a0908", color: "#f9f9f7", fontFamily: "system-ui, sans-serif", padding: 24 }}>
        <p>TEST MODE — NOT LIVE RESTAURANT OPERATIONS</p>
        <h1>Restaurant Pilot Mode is off</h1>
        <p>This session is closed. Guest ordering and guest payments stay off.</p>
      </main>
    );
  }

  if (pinPadOn && pinLocked) {
    return (
      <PinPad
        title={pinBind ? "Manager PIN to register this device" : "Enter your login PIN"}
        onComplete={pinBind ? bindStaffDevice : submitStaffPin}
        confirmLabel={pinBind ? "Register device" : "Access Register"}
        onSync={pinBind ? undefined : syncStaffPins}
        onRegister={!readPinDevice() && !pinBind ? () => { setPinBind(true); setPinMessage("A manager enters their PIN once. Then staff use their own PIN."); } : undefined}
        message={pinMessage}
        shake={pinShake}
        branchLabel={pinBranch}
        syncing={pinSyncing}
        appearance={appearance}
        onToggleAppearance={toggleAppearance}
      />
    );
  }

  const groups = workspaceGroups(workspacesForSession({
            audience: devSession?.audience || (devSession && demoAccess ? "development" : null),
            role,
            mfaVerified: devSession?.mfaVerified === true,
            tenantId: devSession?.tenantId || null,
          }));
  return (
    <div className="svc svc-live" data-testid="restaurant-sim" data-hosted={hostedAuth ? "1" : "0"} data-workspace={workspace} data-branch={branchId} data-revision={revision} data-role={role} data-appearance={appearance}>
      <header className="svc-header nac-staff-header">
        <div className="nac-staff-bar">
          <img className="svc-logo" src={appearance === "dark" ? "/nac-logo-on-teal.svg" : "/nac-logo.svg"} alt="NAC" />
          <h1 className="nac-staff-branch">{branch ? branch.label : "Branch unavailable"}</h1>
          <p className="nac-staff-role">{ROLES.find((row) => row.id === role)?.label || role}</p>
          <p className="nac-test-mode" data-testid="staging-banner">Test mode</p>
          <button type="button" className="nac-staff-appearance" aria-pressed={appearance === "dark"} onClick={toggleAppearance}>
            {appearance === "dark" ? "Light" : "Dark"}
          </button>
          {pinPadOn && (
            <button type="button" className="nac-staff-exit" onClick={lockPinPad}>Exit</button>
          )}
        <nav className="svc-workspace nac-staff-workspaces" aria-label="Restaurant workspace">
          <select aria-label="Switch workspace" value={workspace} onChange={(event) => setWorkspace(event.target.value)}>
            {groups.map((group) => (
              <optgroup key={group.label} label={group.label === "Production" ? "Kitchen and bar" : group.label}>
                {group.items.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
              </optgroup>
            ))}
          </select>
          {groups.map((group) => (
            <section key={group.label} aria-label={pinPadHostAllowed(typeof window === "undefined" ? "" : window.location.hostname) && group.label === "Production" ? "Kitchen and bar" : group.label}>
              {group.items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-current={workspace === item.id ? "page" : undefined}
                  onClick={() => setWorkspace(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </section>
          ))}
        </nav>
          <details className="nac-staff-menu" open={process.env.NODE_ENV === "test" ? true : undefined}>
            <summary>Menu</summary>
            <div className="nac-staff-menu-body">
        {role !== "waiter" && <label data-live-hide={role === "host" && !editing ? "1" : undefined}>
          Branch
          <select value={branchId} onChange={(event) => switchBranch(event.target.value)}>
            {BRANCHES.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
          </select>
        </label>}
        {databaseMode && !hostedAuth && (
          <form data-testid="service-pin-form" onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const result = await devPinLogin({
              employeeId: String(data.get("employeeId") || ""),
              pin: String(data.get("pin") || ""),
              branchId,
              deviceSecret: String(data.get("deviceSecret") || ""),
            });
            if (!result?.ok || result.audience !== "service") {
              setBanner(mappedReasonText(result?.reason, "Service PIN was rejected."));
              return;
            }
            setDevToken(result.token);
            setDevSession(result);
            setRole(result.role);
            setBranchId(result.branchId || branchId);
            setBanner(`${result.role} signed in with a service PIN. Management OS stays on email and MFA.`);
          }}>
            <input name="employeeId" aria-label="Employee" autoComplete="off" />
            <input name="pin" aria-label="Service PIN" type="password" inputMode="numeric" autoComplete="off" />
            <input name="deviceSecret" aria-label="Device secret" autoComplete="off" />
            <button type="submit">Sign in with PIN</button>
          </form>
        )}
        {workspace === "cashier" && (
          <p className="csh-identity">
            <span>Cashier</span>
            <span className="csh-test">Test mode · payments are not captured</span>
          </p>
        )}
        <div className="svc-chrome">
          {workspace === "cashier" && (
            <button type="button" className="svc-desk-summary" aria-expanded={deskOpen} onClick={() => setDeskOpen((open) => !open)}>Desk</button>
          )}
          <div className="svc-chrome-body" hidden={workspace === "cashier" && !deskOpen}>
        <nav className="svc-roles" aria-label="Service role">
          {ROLES.map((row) => (
            <button
              key={row.id}
              type="button"
              aria-current={role === row.id ? "page" : undefined}
              disabled={hostedAuth && row.id !== (devSession?.role || role)}
              onClick={() => chooseRole(row.id)}
            >
              {row.label}
            </button>
          ))}
        </nav>
        <span className="svc-role-chip">Signed in as {ROLES.find((row) => row.id === role)?.label || role}</span>
        {pinPadOn && (
          <button type="button" className="nac-pin-switch" onClick={lockPinPad}>Switch user</button>
        )}
        {role !== "waiter" && <label data-live-hide={role === "host" && !editing ? "1" : undefined}>
          Desk access
          <select aria-label="Desk access" value={access} onChange={(event) => { setAccess(event.target.value); setEditing(false); }}>
            <option value="host">Host</option>
            <option value="manager">Manager</option>
          </select>
        </label>}
        {role !== "waiter" && databaseMode && devSession && !demoAccess && (
          <button type="button" onClick={registerPasskey}>Register passkey</button>
        )}
        {editing && canEditFloor && (
          <button type="button" onClick={() => setEditing(false)}>Back to service</button>
        )}
        {demoMode && (
          <button
            type="button"
            data-testid="reset-demo"
            onClick={async () => {
              if (databaseMode) {
                let result = await dispatch("resetDemo", {}, "Demonstration data cleared on this Mac only.");
                // Host tokens cannot reset. The local demo opens a manager session; other local databases still use the password.
                if (result?.ok === false && result?.reason === "role_forbidden") {
                  const managerAccount = localDemoAccount("manager", branchId);
                  const manager = demoAccess && managerAccount
                    ? await devDemoLogin(managerAccount.email, managerAccount.role)
                    : await devLogin(`manager.${branchId}@nac.test`, String(devPassword || "local-dev").trim() || "local-dev", "manager");
                  if (manager?.ok && manager.token) {
                    setDevToken(manager.token);
                    setDevSession(manager);
                    setDevEmail(manager.email || `manager.${branchId}@nac.test`);
                    result = await dispatch("resetDemo", {}, "Demonstration data cleared on this Mac only.");
                  }
                }
                if (result?.ok === false) {
                  setBanner(mappedReasonText(result.reason || "service_unavailable", "That action could not be completed. Nothing was saved."));
                  return;
                }
              }
              ["khobar", "riyadh", "jeddah"].forEach((id) => localStorage.removeItem(`nac-restaurant-sim:v1:${id}`));
              window.location.reload();
            }}
          >
            Reset demo
          </button>
        )}
        {role === "waiter" && (
          <p className="svc-sr" data-testid="service-summary">
            {`${branch ? branch.label : "Branch unavailable"} · open sessions ${summary.openSessions} · paid bills ${summary.paidBills} · visits ${summary.visits}`}
          </p>
        )}
        {role !== "waiter" && <details className="svc-dev">
          <summary>Developer</summary>
          <p className="svc-sim">{databaseMode
            ? (process.env.REACT_APP_RESTAURANT_MAIN_SITE === "1"
              ? "Development/test mode on NAC OS. Synthetic records only. Payments are not captured."
              : "Staging test database on this computer. Payments are not captured.")
            : "Simulated service only. Payments, printers, and guest notifications are not connected."}</p>
          <p className="svc-truth">{ROLES.find((row) => row.id === role)?.hint || "Service workspace."}</p>
          {identity.ok ? (
            <p className="svc-truth" data-testid="service-identity">One order, one ticket, and one bill for each session.</p>
          ) : (
            <p role="alert" data-testid="service-identity">{reasonText(identity.reason)}</p>
          )}
          <p className="svc-truth" data-testid="service-summary">
            {databaseMode && !serviceLoaded
              ? "Restaurant service unavailable. Counts are not shown."
              : `${branch ? branch.label : "Branch unavailable"} · open sessions ${summary.openSessions} · paid bills ${summary.paidBills} · visits ${summary.visits} · consumption previews ${consumption.length} · stock posted ${consumption.filter((row) => row.postsStock).length} · ${databaseMode ? "staging test database" : "simulated, nothing written"}`}
            {serviceRead?.directAnswer ? ` Ask NAC: ${serviceRead.directAnswer}` : ""}
          </p>
        </details>}
          </div>
        </div>
            </div>
          </details>
        </div>
        {nacStagingEnabled() && <p className="svc-sr">{STAGING_LABEL} — simulated orders and payments only. No guest is notified.</p>}
      </header>
      <p className={`svc-banner${demoMode ? " svc-banner-demo" : ""}`} role="status" data-testid="service-banner"><DrawnCheck show={confirmationDrawn(banner)} />{demoMode ? demoBannerPrefix() : ""}{banner}</p>
      {databaseMode && !devSession && hostedAuth ? (
        <form className="svc-card nac-staff-signin" onSubmit={async (event) => {
          event.preventDefault();
          setRestaurantBranch(branchId);
          const result = await devState();
          if (result?.reason === "pilot_disabled") {
            setPilotClosed(true);
            return;
          }
          if (!result?.ok || !result.state) {
            setBanner(mappedReasonText(
              result?.reason,
              "The restaurant service did not respond. Counts are not shown.",
            ));
            return;
          }
          setServiceLoaded(true);
          setDevSession({ ok: true, role: result.role, branchId: result.state.branchId, email: result.email, audience: result.audience || (pinPadOn ? "service" : undefined), mfaVerified: result.mfaVerified === true });
          setRole(result.role);
          if (result.state.branchId) {
            setBranchId(result.state.branchId);
            setRestaurantBranch(result.state.branchId);
          }
          setRestaurant((prev) => ({ ...prev, state: result.state, menu: prev.menu }));
          setBanner(process.env.REACT_APP_RESTAURANT_MAIN_SITE === "1"
            ? "Development/test mode. Signed in with the NAC OS session. Payments are not captured."
            : "Signed in with the NAC OS session.");
        }}>
          <h2>NAC staff sign-in</h2>
          <p>{process.env.REACT_APP_RESTAURANT_MAIN_SITE === "1"
            ? "Development/test mode. Uses the NAC OS session already on this device. Payments are not captured."
            : "Uses the NAC OS session already on this device. No restaurant password is stored here."}</p>
          <button type="submit" className="svc-primary">Continue</button>
        </form>
      ) : databaseMode && !devSession && demoAccess ? (
        <section className="svc-card" data-testid="local-demo-signin">
          <h2>Local demo</h2>
          <p>{devToken()
            ? "Opening the saved demo session."
            : "Signing in as the Khobar manager. No password is used on this computer."}</p>
        </section>
      ) : databaseMode && !devSession ? (
        <form className="svc-card nac-staff-signin" onSubmit={async (event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const email = String(data.get("staff") || "");
          const password = String(data.get("password") || "");
          setDevEmail(email);
          setDevPassword(password);
          const result = await devLogin(email, password, email.startsWith("host.riyadh") ? "host" : email.split(".")[0]);
          if (!result?.ok) {
            setBanner(mappedReasonText(result?.reason, "Sign in failed. Use the local development password from scripts/local-restaurant/.env."));
            return;
          }
          setDevToken(result.token);
          setDevSession(result);
          setRole(result.role);
          setBranchId(result.branchId);
          setBanner("Signed in to the local development database.");
        }}>
          <h2>Local development sign-in</h2>
          <p>Synthetic staff only. This password is not a production credential.</p>
          <label>
            Staff
            <select aria-label="Development staff" name="staff" value={devEmail} onChange={(event) => setDevEmail(event.target.value)}>
              <option value="host.khobar@nac.test">Host Khobar</option>
              <option value="waiter.khobar@nac.test">Waiter Khobar</option>
              <option value="kitchen.khobar@nac.test">Kitchen Khobar</option>
              <option value="cashier.khobar@nac.test">Cashier Khobar</option>
              <option value="host.riyadh@nac.test">Host Riyadh</option>
              <option value="manager.khobar@nac.test">Manager Khobar</option>
            </select>
          </label>
          <label>
            Password
            <input
              name="password"
              type="password"
              defaultValue=""
              onChange={(event) => setDevPassword(event.target.value)}
              onInput={(event) => setDevPassword(event.currentTarget.value)}
              autoComplete="current-password"
            />
          </label>
          <button type="submit" className="svc-primary">Sign in</button>
          <button type="button" onClick={loginWithPasskey}>Sign in with passkey</button>
        </form>
      ) : (
      <main>
        {editing && canEditFloor ? (
          <LayoutEditor
            serviceState={restaurant.state}
            layoutStorage={layoutStorage}
            initialDocument={layoutDoc}
            databaseMode={databaseMode}
            onOperate={dispatch}
            onSaved={(document) => {
              if (!databaseMode) return setLocalLayout(document);
              const active = document.layouts.find((row) => row.id === document.activeId) || document.layouts[0];
              return dispatch("saveLayout", { name: active?.name || "Draft", document });
            }}
            onClose={() => setEditing(false)}
          />
        ) : (
          <>
            {workspace === "service-manager" && (
              <ManagerDashboard
                restaurant={restaurant}
                orderMenu={orderMenu}
                dispatch={dispatch}
                onEditFloor={canEditFloor && !editing ? () => setEditing(true) : null}
                canEditFloor={canEditFloor}
                canManageTableStatus={canManageTableStatus}
                onRole={(next) => databaseMode ? setWorkspace(defaultWorkspace(next)) : setRole(next)}
              />
            )}
            {(workspace === "reception" || workspace === "floor") && <HostWorkspace key={branchId} {...shared} />}
            {workspace === "waiter" && <WaiterWorkspace key={branchId} {...shared} />}
            {workspace === "runner" && <RunnerWorkspace restaurant={restaurant} role={role} dispatch={dispatch} />}
            {(workspace === "kitchen" || workspace === "bar" || workspace === "expediter") && (
              <KitchenWorkspace
                key={`${branchId}:${workspace}`}
                {...shared}
                initialStation={workspace === "kitchen" ? "" : workspace}
                canRoute={role === "manager" || role === "kitchen" || role === "administrator"}
              />
            )}
            {workspace === "cashier" && <CashierWorkspace key={branchId} {...shared} />}
            {["overview", "guest-crm", "menu", "inventory", "haccp", "operations", "analytics", "ask", "settings"].includes(workspace) && (
              <ManagementEvidence
                workspace={{ id: workspace, label: workspace, view: workspace === "guest-crm" || workspace === "ask" || workspace === "operations" ? "intelligence" : workspace === "haccp" ? "food-bible" : workspace === "analytics" ? "reports" : workspace }}
                restaurant={restaurant}
                session={devSession}
              />
            )}
          </>
        )}
      </main>
      )}
    </div>
  );
}
