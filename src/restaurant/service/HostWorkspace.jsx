import React, { useEffect, useRef, useState } from "react";
import ServiceFloor from "./ServiceFloor";
import ReceptionTimeline from "./ReceptionTimeline";
import ReceptionPace from "./ReceptionPace";
import { currentSeatedCovers, guestHistory } from "../platformContract";
import { serviceDateValue as dateValue, shiftServiceDate } from "./floorLayout";
import { fuzzyMatch } from "./fuzzyMatch";
import DrawnCheck, { confirmationDrawn } from "./DrawnCheck";
import { DEFAULT_SHIFTS, activeLayout } from "./layoutDocument";
import { floorPhase, recommendTables, recommendTableCombos } from "./seatingAdvice";
import { planDurationEdit, planTimeDrop, servicePeriodDraft } from "../pro/phase5Reservations";
import { devIntelligence } from "../devApi/client";
import { canBookParty, combinedSeatsFit, slotInventory } from "./bookingInventory";
import { KHOBAR_TABLES } from "../layouts/khobarFloor";
import {
  StayDetailsEditor,
  GuestProfileEditor,
  MergeGuestsForm,
  WaitlistPriorityControl,
} from "./ReservationDesk";
import {
  formatServiceTime,
  guestName,
  reasonText,
  serviceSlots,
  statusLabel,
} from "./serviceShared";

function knownSeats(table) {
  if (!table || (table.capacity !== "verified" && table.capacity !== "operational")) return null;
  return Number.isFinite(table.maxSeats) ? table.maxSeats : null;
}

const GROUPS = [
  ["upcoming", "Upcoming", (row) => row.status === "booked"],
  ["arrived", "Arrived", (row) => row.status === "arrived"],
  ["seated", "Seated", (row) => row.status === "seated"],
  ["left", "Left", (row) => row.status === "completed"],
  ["cancelled", "Cancelled", (row) => row.status === "cancelled"],
  ["no_show", "No-show", (row) => row.status === "no_show"],
];

const AREAS = [
  ["indoor", "Indoor"],
  ["outdoor", "Outdoor"],
  ["bar", "Bar"],
  ["waiting", "Waiting area"],
];
const DURATIONS = ["60", "90", "120", "150"];
const TAGS = ["VIP", "Birthday", "Anniversary", "Allergy"];
const PERKS = ["Window", "Quiet", "High chair", "Birthday dessert"];

function serviceable(table) {
  return Boolean(table && table.status === "open" && table.active !== false && !table.removed);
}

function onServiceDate(reservation, serviceDate, today) {
  if (serviceDate === today && ["arrived", "seated"].includes(reservation.status)) return true;
  if (reservation.date) return reservation.date === serviceDate;
  return serviceDate === today;
}

function coversOf(rows) {
  if (rows.some((row) => !Number.isFinite(row.partySize))) return null;
  return rows.reduce((sum, row) => sum + row.partySize, 0);
}

function coverInventoryLine(inventory, tables) {
  const active = (tables || []).filter((row) => row && !row.removed && row.active !== false);
  const allVerified = active.length > 0 && active.every((row) => row.capacity === "verified");
  if (allVerified) return `Bookable covers ${inventory.remaining} of ${inventory.total}.`;
  return `Operational estimate ${inventory.remaining} of ${inventory.total}. Not surveyed seating capacity.`;
}

export default function HostWorkspace({
  restaurant,
  dispatch,
  report,
  screen,
  setScreen,
  currentTime,
  onRole,
  layoutDoc,
  onEditFloor,
  role = "host",
  intelligence = devIntelligence,
}) {
  const state = restaurant.state;
  const khobar = state.branchId === "khobar";
  const today = dateValue(new Date(currentTime));
  const layout = layoutDoc ? activeLayout(layoutDoc) : null;
  const shifts = layout?.shifts?.length ? layout.shifts : DEFAULT_SHIFTS;
  const [name, setName] = useState("");
  const [lastName, setLastName] = useState("");
  const [partySize, setPartySize] = useState("2");
  const [largeParty, setLargeParty] = useState("");
  const [time, setTime] = useState("19:30");
  const [draftDate, setDraftDate] = useState(today);
  const [serviceDate, setServiceDate] = useState(today);
  const [shiftId, setShiftId] = useState("dinner");
  const [selectedReservationId, setSelectedReservationId] = useState(null);
  const [selectedTableId, setSelectedTableId] = useState(null);
  const [selectedLabel, setSelectedLabel] = useState(null);
  const [guestQuery, setGuestQuery] = useState("");
  const [profileId, setProfileId] = useState(null);
  const [waitName, setWaitName] = useState("");
  const [waitParty, setWaitParty] = useState("2");
  const [draft, setDraft] = useState(null);
  const [addMenu, setAddMenu] = useState(false);
  const [tableSheet, setTableSheet] = useState(null);
  const [pendingSeatTableId, setPendingSeatTableId] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const [seatPrompt, setSeatPrompt] = useState(null);
  const [mode, setMode] = useState(null);
  const [joinIds, setJoinIds] = useState([]);
  const [seatPickIds, setSeatPickIds] = useState([]);
  useEffect(() => {
    setSeatPrompt(null);
    setSeatPickIds([]);
    setMode(null);
  }, [selectedReservationId]);
  const [openGroups, setOpenGroups] = useState({});
  const [waitOpen, setWaitOpen] = useState(false);
  const [drag, setDrag] = useState(null);
  const [combineOffer, setCombineOffer] = useState(null);
  const [turnover, setTurnover] = useState(() => {
    try {
      return window.localStorage.getItem("nac-turnover") === "cleaning" ? "cleaning" : "immediate";
    } catch {
      return "immediate";
    }
  });
  const [listWidth, setListWidth] = useState(30);
  const [wide, setWide] = useState(() => (
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(min-width: 701px)").matches
      : false
  ));
  const [floorView, setFloorView] = useState("floor");
  const [phonePane, setPhonePane] = useState("floor");
  const [board, setBoard] = useState(null);
  const [adjustments, setAdjustments] = useState({});
  const [priorityOverrides, setPriorityOverrides] = useState({});
  const [createdPeriods, setCreatedPeriods] = useState([]);
  const [deskNotice, setDeskNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState({});
  const tabSwitchRef = useRef(null);
  useEffect(() => {
    const root = tabSwitchRef.current;
    const ink = root?.querySelector(".desk-tab-ink");
    const selected = root?.querySelector('[aria-selected="true"]');
    if (!ink || !selected) return;
    ink.style.width = `${selected.offsetWidth}px`;
    ink.style.transform = `translateX(${selected.offsetLeft}px)`;
  }, [phonePane, floorView]);
  useEffect(() => {
    let cancelled = false;
    intelligence({ action: "reservationBoard" }).then((result) => {
      if (!cancelled && result?.ok) setBoard(result);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [intelligence, state.branchId]);
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return undefined;
    const query = window.matchMedia("(min-width: 701px)");
    const apply = () => setWide(query.matches);
    apply();
    query.addEventListener?.("change", apply);
    return () => query.removeEventListener?.("change", apply);
  }, []);
  const [phone, setPhone] = useState("");
  const [area, setArea] = useState("indoor");
  const [duration, setDuration] = useState("90");
  const [tags, setTags] = useState([]);
  const [perk, setPerk] = useState("");
  const [note, setNote] = useState("");
  const dropRef = useRef(null);

  const shift = shifts.find((row) => row.id === shiftId) || shifts[shifts.length - 1];
  const query = guestQuery.trim().toLowerCase();
  function withBoard(reservation) {
    if (!reservation) return reservation;
    const extra = board?.reservations?.find((row) => row.id === reservation.id);
    const local = adjustments[reservation.id];
    const durationCandidate = local && Object.prototype.hasOwnProperty.call(local, "durationMinutes")
      ? local.durationMinutes
      : (extra && Object.prototype.hasOwnProperty.call(extra, "durationMinutes") ? extra.durationMinutes : reservation.durationMinutes);
    return {
      ...reservation,
      time: local?.time || extra?.time || reservation.time,
      durationMinutes: Number.isInteger(durationCandidate) ? durationCandidate : null,
      source: local?.source ?? reservation.source ?? extra?.source ?? null,
    };
  }
  const dayReservations = state.reservations.filter((row) => onServiceDate(row, serviceDate, today)).map(withBoard);
  const namedPeriods = [...(board?.periods || []), ...createdPeriods];
  const visibleReservations = dayReservations.filter((row) => matchesShift(row, shift) && matchesQuery(state, row, query));
  const selectedReservation = state.reservations.find((row) => row.id === selectedReservationId) || null;
  const selectedView = selectedReservation ? withBoard(selectedReservation) : null;
  const selectedTable = state.tables.find((row) => row.id === selectedTableId)
    || state.tables.find((row) => row.label === selectedLabel)
    || null;
  const activeLabel = selectedLabel || selectedTable?.label || null;
  const mapService = selectedTable && selectedTable.label === activeLabel ? selectedTable : state.tables.find((row) => row.label === activeLabel) || null;
  const profileGuest = state.guests.find((guest) => guest.id === (profileId || selectedReservation?.guestId)) || null;
  const history = profileGuest ? guestHistory({ guest: profileGuest, visits: state.visits, branchId: state.branchId }) : null;
  const guests = state.guests.filter((guest) => !query || guest.name.toLowerCase().includes(query));
  const openSessions = state.sessions.filter((row) => row.status === "open");
  const seatedSession = (selectedReservation
    ? openSessions.find((row) => row.reservationId === selectedReservation.id)
    : (openSessions.length === 1 ? openSessions[0] : null)) || null;
  const sessionTable = state.tables.find((row) => row.id === seatedSession?.tableId) || null;
  const seatPickTables = seatPickIds
    .map((id) => state.tables.find((row) => row.id === id))
    .filter(Boolean);
  const primarySeatTable = (seatPrompt && state.tables.find((row) => row.id === seatPrompt.tableId))
    || (seatPickTables[0] || null)
    || mapService;
  const seatTargets = (() => {
    const ids = new Set(seatPickIds);
    if (primarySeatTable?.id) ids.add(primarySeatTable.id);
    return [...ids].map((id) => state.tables.find((row) => row.id === id)).filter(Boolean);
  })();
  const seatFit = selectedReservation
    ? combinedSeatsFit(seatTargets.length ? seatTargets : (mapService ? [mapService] : []), selectedReservation.partySize)
    : { fits: false, seats: null };
  const tooBig = Boolean(
    selectedReservation
    && seatTargets.length <= 1
    && knownSeats(mapService) != null
    && selectedReservation.partySize > knownSeats(mapService),
  );
  const canSeat = ["booked", "arrived"].includes(selectedReservation?.status)
    && seatTargets.length > 0
    && seatTargets.every(serviceable)
    && seatFit.fits;
  const liveCovers = currentSeatedCovers(state);
  const inventory = slotInventory({ tables: state.tables, reservations: dayReservations, date: serviceDate });
  const multiMode = mode === "seatPick" || mode === "join";
  const multiIds = mode === "join" ? joinIds : seatPickIds;
  const pickedLabels = multiMode
    ? state.tables.filter((row) => multiIds.includes(row.id)).map((row) => row.label)
    : [];
  const verifiedCovers = pickedLabels.length && state.tables
    .filter((row) => multiIds.includes(row.id))
    .every((row) => row.capacity === "verified" && Number.isFinite(row.maxSeats))
    ? state.tables.filter((row) => multiIds.includes(row.id)).reduce((sum, row) => sum + row.maxSeats, 0)
    : null;

  dropRef.current = (payload, label) => {
    if (mode === "seatPick" || mode === "join") return;
    const table = state.tables.find((row) => row.label === label && !row.removed);
    if (payload.kind === "seat") {
      // Drag only proposes the table. Host confirms with Seat here.
      const reservation = state.reservations.find((row) => row.id === payload.reservationId);
      setSelectedReservationId(payload.reservationId);
      setSelectedTableId(table?.id || null);
      setSelectedLabel(table?.label || label);
      setSeatPrompt(table ? { reservationId: payload.reservationId, tableId: table.id, label: table.label } : null);
      setSeatPickIds(table ? [table.id] : []);
      setDrawer(true);
      if (!table) {
        report("That table is not in the service book.");
        return;
      }
      const seats = knownSeats(table);
      if (reservation && seats != null && reservation.partySize > seats) {
        setMode("seatPick");
        report(`Table ${table.label} has ${seats} covers. Select more open tables for this party of ${reservation.partySize}, then Seat here.`);
      } else {
        setMode(null);
      }
    }
    if (payload.kind === "move") {
      const from = state.tables.find((row) => row.label === payload.from && !row.removed);
      if (!table || !from || table.label === from.label) return;
      if (!serviceable(table)) {
        report(`Table ${table.label} is not open.`);
        return;
      }
      setCombineOffer({ fromLabel: from.label, toId: table.id, toLabel: table.label });
    }
  };

  function beginDrag(event, payload) {
    if (event.button != null && event.button !== 0) return;
    const start = { x: event.clientX, y: event.clientY, moved: false };
    function move(next) {
      if (!start.moved && Math.abs(next.clientX - start.x) + Math.abs(next.clientY - start.y) < 8) return;
      start.moved = true;
      const hit = document.elementFromPoint(next.clientX, next.clientY);
      setDrag({ ...payload, x: next.clientX, y: next.clientY, over: hit?.closest?.("[data-label]")?.getAttribute("data-label") || null });
    }
    function up(next) {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      const hit = document.elementFromPoint(next.clientX, next.clientY);
      const label = hit?.closest?.("[data-label]")?.getAttribute("data-label") || null;
      setDrag(null);
      if (start.moved && label) dropRef.current(payload, label);
    }
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  function chooseTable(label) {
    setSelectedLabel(label);
    const service = state.tables.find((row) => row.label === label && row.active !== false && !row.removed) || null;
    setSelectedTableId(service ? service.id : null);
    if (service && !serviceable(service) && mode !== "move" && mode !== "join" && mode !== "seatPick") {
      report(`Table ${label} is ${service.status === "cleaning" ? "being cleaned" : "occupied"}. It is not available for a new party.`);
    }
    if (mode === "move" && service) {
      transferTo(service);
      setMode(null);
      return;
    }
    if (mode === "join" || mode === "seatPick") {
      toggleMulti(service, label);
      return;
    }
    if (
      service
      && serviceable(service)
      && selectedReservation
      && ["booked", "arrived"].includes(selectedReservation.status)
    ) {
      setSeatPrompt({ reservationId: selectedReservation.id, tableId: service.id, label: service.label });
      setSeatPickIds([service.id]);
      setTableSheet(null);
      return;
    }
    if (service && serviceable(service)) {
      setTableSheet({ id: service.id, label: service.label });
    }
  }

  function toggleMulti(service, label) {
    const ids = mode === "join" ? joinIds : seatPickIds;
    const setIds = mode === "join" ? setJoinIds : setSeatPickIds;
    if (!service) {
      report("That table is not in the service book.");
      return;
    }
    if (ids.includes(service.id)) {
      const next = ids.filter((id) => id !== service.id);
      setIds(next);
      if (mode === "seatPick") {
        setSeatPrompt(next[0]
          ? {
            reservationId: selectedReservation?.id,
            tableId: next[0],
            label: state.tables.find((row) => row.id === next[0])?.label || label,
          }
          : null);
      }
      return;
    }
    if (mode === "join" && seatedSession && (service.id === seatedSession.tableId || (seatedSession.combinedTableIds || []).includes(service.id))) {
      report(`Table ${label} is already in this dining session.`);
      return;
    }
    if (!serviceable(service)) {
      report(`Table ${label} is not open.`);
      return;
    }
    const anchorId = mode === "join" ? sessionTable?.id : ids[0];
    const anchor = state.tables.find((row) => row.id === anchorId);
    if (anchor?.branchId && service.branchId && anchor.branchId !== service.branchId) {
      report("Those tables are not on this branch.");
      return;
    }
    if (mode === "seatPick" && selectedReservation && !seatPrompt) {
      setSeatPrompt({ reservationId: selectedReservation.id, tableId: service.id, label: service.label });
    }
    setIds([...ids, service.id]);
  }

  async function seatOn(table, reservationId, extraTables = [], knownReservation = null) {
    const reservation = knownReservation
      || state.reservations.find((row) => row.id === (reservationId || selectedReservation?.id));
    if (!reservation || !["booked", "arrived"].includes(reservation.status)) {
      report("Choose a guest who is waiting for a table.");
      return;
    }
    const primary = table || primarySeatTable;
    if (!primary) {
      report("That table is not in the service book.");
      return;
    }
    const extras = [...new Set([
      ...extraTables.map((row) => (typeof row === "string" ? row : row?.id)).filter(Boolean),
      ...seatPickIds,
    ])].filter((id) => id !== primary.id);
    const pack = [primary, ...extras.map((id) => state.tables.find((row) => row.id === id)).filter(Boolean)];
    if (pack.some((row) => !serviceable(row))) {
      report("Choose open tables only.");
      return;
    }
    const fit = combinedSeatsFit(pack, reservation.partySize);
    if (!fit.fits) {
      report(`Party of ${reservation.partySize} needs more seats. Select additional open tables.`);
      setMode("seatPick");
      return;
    }
    const names = pack.map((row) => row.label).join(" + ");
    const label = guestName(state, reservation.guestId);
    let result = dispatch(
      "seatParty",
      [reservation.id, primary.id, extras],
      `${label} is seated on ${names}. Dining session is open — waiter can punch the order.`,
    );
    if (result && typeof result.then === "function") result = await result;
    if (result?.ok === false && result?.reason === "action_unknown") {
      result = dispatch(
        "assignTable",
        [reservation.id, primary.id],
        `${label} is seated on table ${primary.label}. The waiter opens the dining session.`,
      );
      if (result && typeof result.then === "function") result = await result;
    }
    if (result?.ok) {
      setSelectedReservationId(reservation.id);
      setSelectedTableId(primary.id);
      setSelectedLabel(primary.label);
      setSeatPrompt(null);
      setSeatPickIds([]);
      setMode(null);
      setDrawer(true);
    }
    return result;
  }

  function confirmSeatHere() {
    if (!seatPrompt && !seatPickIds.length) return;
    const table = (seatPrompt && state.tables.find((row) => row.id === seatPrompt.tableId))
      || state.tables.find((row) => row.id === seatPickIds[0])
      || null;
    seatOn(table, seatPrompt?.reservationId || selectedReservation?.id);
  }

  function beginMultiSeat() {
    if (!selectedReservation || !["booked", "arrived"].includes(selectedReservation.status)) {
      report("Choose a guest who is waiting for a table.");
      return;
    }
    setMode("seatPick");
    setSeatPickIds([]);
    setSeatPrompt(null);
    setJoinIds([]);
    report("Tap open tables. Tap a selected table again to remove it, then Combine tables.");
  }

  function beginCombine() {
    if (!seatedSession || !sessionTable) {
      report("Seat the party before combining more tables.");
      return;
    }
    setMode("join");
    setJoinIds([]);
    setSeatPickIds([]);
    setSeatPrompt(null);
    report("Tap open tables to join this session. Tap again to remove a table, then Combine tables.");
  }

  function cancelSelection() {
    setMode(null);
    setJoinIds([]);
    setSeatPickIds([]);
    setSeatPrompt(null);
  }

  function confirmSelection() {
    if (mode === "join") {
      if (!seatedSession || !sessionTable) return;
      const tables = joinIds.map((id) => state.tables.find((row) => row.id === id));
      if (!tables.length || tables.some((table) => !serviceable(table) || table.branchId !== sessionTable.branchId)) {
        report("Choose open tables on this branch.");
        return;
      }
      const names = tables.map((table) => table.label).join(", ");
      dispatch("combineTables", [seatedSession.id, joinIds], `Joined table ${names} with this session.`);
      setMode(null);
      setJoinIds([]);
      return;
    }
    if (mode !== "seatPick" || !seatPickIds.length) return;
    const table = state.tables.find((row) => row.id === seatPickIds[0]) || null;
    seatOn(table, selectedReservation?.id);
  }

  function transferTo(destination, fromLabel) {
    const from = fromLabel ? state.tables.find((row) => row.label === fromLabel) : sessionTable;
    const session = state.sessions.find((row) => row.status === "open" && (row.id === from?.sessionId || row.tableId === from?.id))
      || (!fromLabel ? seatedSession : null);
    if (!session) {
      report("Open the dining session before moving this party.");
      return;
    }
    if (!destination || destination.id === session.tableId) {
      report("Choose a different open table.");
      return;
    }
    if (!serviceable(destination)) {
      report(`Table ${destination.label} is not open.`);
      return;
    }
    const reservation = state.reservations.find((row) => row.id === session.reservationId);
    if (knownSeats(destination) != null && reservation && reservation.partySize > knownSeats(destination)) {
      report(`Party of ${reservation.partySize} is larger than table ${destination.label}'s ${knownSeats(destination)} seats.`);
      return;
    }
    dispatch("transferTable", [session.id, destination.id], `Session moved to table ${destination.label}.`);
    setSelectedLabel(destination.label);
    setSelectedTableId(destination.id);
  }

  function confirmCombine() {
    if (!combineOffer) return;
    const from = state.tables.find((row) => row.label === combineOffer.fromLabel && !row.removed);
    const session = state.sessions.find((row) => row.status === "open" && (row.id === from?.sessionId || row.tableId === from?.id));
    if (!session) {
      report("Open the dining session before combining these tables.");
      setCombineOffer(null);
      return;
    }
    dispatch(
      "combineTables",
      [session.id, [combineOffer.toId]],
      `Tables ${combineOffer.fromLabel} and ${combineOffer.toLabel} share one dining session.`,
    );
    setSelectedLabel(combineOffer.toLabel);
    setSelectedTableId(combineOffer.toId);
    setCombineOffer(null);
  }

  function confirmMoveInstead() {
    if (!combineOffer) return;
    const destination = state.tables.find((row) => row.id === combineOffer.toId);
    transferTo(destination, combineOffer.fromLabel);
    setCombineOffer(null);
  }

  function markLeft() {
    if (!selectedReservation || selectedReservation.status !== "seated") {
      report("Choose the seated guest before marking Left.");
      return;
    }
    const release = turnover === "cleaning" ? "cleaning" : "immediate";
    dispatch(
      "markLeft",
      [selectedReservation.id, release],
      release === "cleaning"
        ? "Guest marked Left. The table stays in Cleaning until Cleaning done."
        : "Guest marked Left. The table is available.",
    );
  }

  function chooseTurnover(next) {
    const mode = next === "cleaning" ? "cleaning" : "immediate";
    setTurnover(mode);
    try {
      window.localStorage.setItem("nac-turnover", mode);
    } catch {
      /* The choice still applies for this screen. */
    }
  }

  function applyPhone(value) {
    setPhone(value);
    const digits = value.replace(/\D/g, "");
    if (digits.length < 6) return;
    const found = state.guests.find((guest) => String(guest.phone || "").replace(/\D/g, "") === digits);
    if (!found) return;
    const parts = String(found.name || "").trim().split(/\s+/);
    setName(parts[0] || "");
    setLastName(parts.slice(1).join(" "));
    report(`${found.name} is already a guest. The profile will be reused.`);
  }

  function move() {
    if (!seatedSession) return;
    if (serviceable(mapService) && mapService.id !== seatedSession.tableId) {
      transferTo(mapService);
      return;
    }
    setMode("move");
    report("Choose the destination table.");
  }

  function rememberCard(reservationId) {
    setScreen((prev) => ({
      ...prev,
      walkCards: {
        ...(prev.walkCards || {}),
        [reservationId]: {
          phone: phone.trim(),
          area,
          duration,
          tags,
          perk,
          note: note.trim(),
          shiftId,
        },
      },
    }));
  }

  function resetCard() {
    setLastName("");
    setPhone("");
    setArea("indoor");
    setDuration("90");
    setTags([]);
    setPerk("");
    setNote("");
  }

  function openDraft(kind, tableId = null) {
    setAddMenu(false);
    setTableSheet(null);
    setPendingSeatTableId(tableId);
    setDraft(kind);
    setName("");
    setLastName("");
    setPartySize("2");
    setLargeParty("");
    setDraftDate(serviceDate);
    setTime(nextDraftTime(currentTime, shift));
    setFieldErrors({});
    resetCard();
  }

  function waitingGuests() {
    return visibleReservations.filter((row) => ["booked", "arrived"].includes(row.status));
  }

  async function seatWaitingGuest(reservation, table) {
    if (!reservation || !table) return;
    setSelectedReservationId(reservation.id);
    setProfileId(reservation.guestId);
    setSelectedTableId(table.id);
    setSelectedLabel(table.label);
    setSeatPrompt({ reservationId: reservation.id, tableId: table.id, label: table.label });
    setSeatPickIds([table.id]);
    setTableSheet(null);
    const fits = knownSeats(table) == null || reservation.partySize <= knownSeats(table);
    if (!fits) {
      setMode("seatPick");
      setDrawer(true);
      report(`Table ${table.label} is too small for this party. Select more open tables, then Seat here.`);
      return;
    }
    if (reservation.status === "booked") {
      const arrived = dispatch("markArrived", reservation.id, `${guestName(state, reservation.guestId)} is ready to sit.`);
      if (arrived && typeof arrived.then === "function") await arrived;
    }
    await seatOn(table, reservation.id, [], { ...reservation, status: "arrived" });
  }

  function selectPartySize(size) {
    setLargeParty("");
    setPartySize(String(size));
  }

  function selectLargeParty() {
    const next = Number(largeParty) > 12 ? String(Number(largeParty)) : "13";
    setPartySize(next);
    if (!largeParty) setLargeParty(next);
  }

  function submitDraft(event) {
    event.preventDefault();
    saveWalk(pendingSeatTableId ? "seat" : "arrived");
  }

  async function saveWalk(kind) {
    try {
    const party = Number(partySize);
    if (!Number.isFinite(party) || party < 1) {
      report("Enter a party size of at least 1.");
      return;
    }
    const guest = [name.trim(), lastName.trim()].filter(Boolean).join(" ");
    if (!name.trim()) {
      report("Guest name required. Enter a first name. Last name is optional.");
      return;
    }
    if (kind === "wait") {
      if (!guest) {
        report("Enter a name and party size. This list is only on the screen.");
        return;
      }
      if (state.developmentDatabase) {
        let saved = dispatch("addWaitlist", { guestName: guest, partySize: party }, "Added to the local development waitlist. The wait is an estimate, not a guaranteed table.");
        if (saved && typeof saved.then === "function") saved = await saved;
        if (!saved?.ok) return;
        setName("");
        resetCard();
        setDraft(null);
        setWaitOpen(true);
        return;
      }
      setScreen((prev) => ({
        ...prev,
        waitSeq: prev.waitSeq + 1,
        waitlist: [...prev.waitlist, { id: `screen-wait-${prev.waitSeq}`, name: guest, partySize: party }],
      }));
      setName("");
      resetCard();
      setDraft(null);
      setWaitOpen(true);
      report("Added to the screen-only waiting list. This is not a reservation.");
      return;
    }
    const walking = draft === "walk";
    const when = walking ? formatServiceTime(new Date(currentTime)) : time;
    const date = walking ? today : draftDate;
    const bookable = canBookParty({
      tables: state.tables,
      reservations: state.reservations,
      partySize: party,
      date,
    });
    if (!bookable.ok) {
      report(bookable.reason === "slot_full"
        ? `That time is full. ${bookable.inventory.remaining} of ${bookable.inventory.total} covers remain. Book again when a table empties.`
        : "Enter a party size of at least 1.");
      return;
    }
    let result = dispatch(
      "reserve",
      { guestName: guest, partySize: party, time: when, date, phone: phone.trim() || null, source: walking ? "walk-in" : "booking" },
      walking
        ? (state.developmentDatabase ? "Walk-in saved in the local development database." : "Walk-in saved.")
        : (state.developmentDatabase ? "Reservation saved in the local development database." : "Reservation saved in this simulation only."),
    );
    if (result && typeof result.then === "function") result = await result;
    if (!result?.ok) return;
    rememberCard(result.reservation.id);
    setSelectedReservationId(result.reservation.id);
    setProfileId(result.guest.id);
    setName("");
    resetCard();
    setDraft(null);
    setDrawer(true);
    if (!walking) return;
    const arrived = dispatch("markArrived", result.reservation.id, `${result.guest.name} is in Arrived. Choose a table when you are ready to seat them.`);
    if (arrived && typeof arrived.then === "function") await arrived;
    if (kind === "seat" || pendingSeatTableId) {
      const table = (pendingSeatTableId && state.tables.find((row) => row.id === pendingSeatTableId)) || mapService;
      setPendingSeatTableId(null);
      const ready = {
        id: result.reservation.id,
        status: "arrived",
        partySize: party,
        guestId: result.guest.id,
      };
      const fits = !table || knownSeats(table) == null || party <= knownSeats(table);
      const seated = serviceable(table) && fits
        ? await seatOn(table, result.reservation.id, [], ready)
        : null;
      if (!seated?.ok) {
        setSelectedReservationId(result.reservation.id);
        setProfileId(result.guest.id);
        setMode("seatPick");
        setDrawer(true);
        report(`${result.guest.name} is ready to sit. Select an open table, then Seat this party.`);
      }
    }
    } catch (error) {
      report(reasonText(error?.reason || "service_action_failed"));
    }
  }

  async function addWait(event) {
    event.preventDefault();
    const nextName = waitName.trim();
    const party = Number(waitParty);
    if (!nextName || !Number.isFinite(party) || party < 1) {
      report("Enter a name and party size.");
      return;
    }
    if (state.developmentDatabase) {
      let saved = dispatch("addWaitlist", { guestName: nextName, partySize: party }, "Added to the local development waitlist. The wait is an estimate, not a guaranteed table.");
      if (saved && typeof saved.then === "function") saved = await saved;
      if (saved?.ok) setWaitName("");
      return;
    }
    setScreen((prev) => ({
      ...prev,
      waitSeq: prev.waitSeq + 1,
      waitlist: [...prev.waitlist, { id: `screen-wait-${prev.waitSeq}`, name: nextName, partySize: party }],
    }));
    setWaitName("");
    report("Added to the screen-only waiting list. This is not a reservation.");
  }

  function bookWait(entry) {
    const result = dispatch(
      "reserve",
      { guestName: entry.name, partySize: entry.partySize, time, date: serviceDate },
      "Waiting list name booked as a reservation.",
    );
    if (!result.ok) return;
    setScreen((prev) => ({ ...prev, waitlist: prev.waitlist.filter((row) => row.id !== entry.id) }));
    setSelectedReservationId(result.reservation.id);
    setProfileId(result.guest.id);
    setDrawer(true);
  }

  function groupIsOpen(id, rows) {
    if (rows.some((row) => row.id === selectedReservationId)) return true;
    if (id === "left" || id === "cancelled" || id === "no_show") return openGroups[id] === true;
    return openGroups[id] !== false;
  }

  function say(text) {
    setDeskNotice(text);
    report(text);
  }

  function othersFor(reservation) {
    return dayReservations.filter((row) => row.id !== reservation.id && row.tableId === reservation.tableId);
  }

  async function moveReservationTime(reservation, nextTime) {
    const current = withBoard(reservation);
    if (nextTime === current.time) return;
    const decision = planTimeDrop({ reservation: current, nextTime, others: othersFor(current) });
    if (!decision.ok) {
      say(decision.reason);
      return;
    }
    const result = await intelligence({
      action: "changeReservation",
      reservationId: current.id,
      time: nextTime,
      durationMinutes: decision.durationMinutes,
    });
    if (!result?.ok) {
      say(result?.reason || "reservation_not_recorded");
      return;
    }
    setAdjustments((prev) => ({
      ...prev,
      [current.id]: { ...(prev[current.id] || {}), time: result.time, durationMinutes: result.durationMinutes },
    }));
    say(`Reservation time saved at ${result.time}.`);
  }

  async function saveDuration(reservation, minutesText) {
    const current = withBoard(reservation);
    const durationMinutes = /^-?\d+$/.test(String(minutesText).trim()) ? Number(String(minutesText).trim()) : undefined;
    const decision = planDurationEdit({ reservation: current, durationMinutes, others: othersFor(current) });
    if (!decision.ok) {
      say(decision.reason);
      return;
    }
    const result = await intelligence({
      action: "saveReservationDuration",
      reservationId: current.id,
      time: current.time,
      durationMinutes: decision.durationMinutes,
    });
    if (!result?.ok) {
      say(result?.reason || "duration_required");
      return;
    }
    setAdjustments((prev) => ({
      ...prev,
      [current.id]: { ...(prev[current.id] || {}), time: result.time || current.time, durationMinutes: result.durationMinutes },
    }));
    say("Duration saved.");
  }

  async function saveSource(reservation, source) {
    const result = await intelligence({ action: "setReservationSource", reservationId: reservation.id, source });
    if (!result?.ok) {
      say(result?.reason || "source_required");
      return;
    }
    setAdjustments((prev) => ({
      ...prev,
      [reservation.id]: { ...(prev[reservation.id] || {}), source: result.source },
    }));
    say("Reservation source saved.");
  }

  async function createPeriod(decision) {
    const checked = decision?.ok ? servicePeriodDraft(decision) : decision;
    if (!checked?.ok) {
      say(checked?.reason || "period_name_required");
      return;
    }
    const result = await intelligence({
      action: "createServicePeriod",
      name: checked.name,
      startsAt: checked.startsAt,
      endsAt: checked.endsAt,
      active: checked.active,
    });
    if (!result?.ok) {
      say(result?.reason || "period_name_required");
      return;
    }
    setCreatedPeriods((prev) => [...prev, {
      id: result.id,
      name: result.name,
      startsAt: result.startsAt,
      endsAt: result.endsAt,
      active: result.active === true,
    }]);
    say(`Service period ${result.name} saved.`);
  }

  function priorityFor(entry) {
    if (Object.prototype.hasOwnProperty.call(priorityOverrides, entry.id)) return priorityOverrides[entry.id];
    const fromBoard = board?.waitlist?.find((row) => row.id === entry.id);
    if (fromBoard && Object.prototype.hasOwnProperty.call(fromBoard, "priority")) {
      return Number.isInteger(fromBoard.priority) ? fromBoard.priority : null;
    }
    return Number.isInteger(entry.priority) ? entry.priority : null;
  }

  async function savePriority(entry, decision) {
    if (!decision?.ok) {
      say(decision?.reason || "priority_not_recorded");
      return;
    }
    const result = await intelligence({ action: "setWaitlistPriority", id: entry.id, priority: decision.priority });
    if (!result?.ok) {
      say(result?.reason || "waitlist_not_recorded");
      return;
    }
    setPriorityOverrides((prev) => ({ ...prev, [entry.id]: result.priority }));
    say(result.priority == null ? "Priority cleared." : `Priority ${result.priority} saved.`);
  }

  const walkCard = selectedReservation ? (screen.walkCards || {})[selectedReservation.id] || null : null;
  const areaName = AREAS.find((row) => row[0] === walkCard?.area)?.[1] || null;
  const seating = selectedReservation && ["booked", "arrived"].includes(selectedReservation.status)
    ? recommendTables({
      tables: state.tables,
      reservations: state.reservations.filter((row) => row.id !== selectedReservation.id),
      partySize: selectedReservation.partySize,
      section: areaName ? walkCard.area : null,
    })
    : null;
  const combos = selectedReservation && ["booked", "arrived"].includes(selectedReservation.status) && tooBig
    ? recommendTableCombos({ tables: state.tables, partySize: selectedReservation.partySize })
    : null;

  return (
    <div className="desk">
      <header className="desk-top">
        <label className="desk-search">
          Search guests
          <input value={guestQuery} onChange={(event) => setGuestQuery(event.target.value)} placeholder="Search reservations" />
        </label>
        <div className="desk-date">
          <button type="button" onClick={() => setServiceDate(shiftServiceDate(serviceDate, -1))} aria-label="Previous date">‹</button>
          <label>
            Service date
            <input type="date" value={serviceDate} onChange={(event) => setServiceDate(event.target.value)} />
          </label>
          <strong>{formatDeskDate(serviceDate)}</strong>
          <button type="button" onClick={() => setServiceDate(shiftServiceDate(serviceDate, 1))} aria-label="Next date">›</button>
        </div>
        <div className="desk-tools">
          <div className="desk-shifts" role="group" aria-label="Shift">
            {shifts.map((row) => (
              <button
                key={row.id}
                type="button"
                aria-pressed={shiftId === row.id}
                onClick={() => setShiftId(row.id)}
              >
                {row.label}
              </button>
            ))}
          </div>
          {onEditFloor && (
            <button type="button" className="svc-primary desk-edit-floor" onClick={onEditFloor}>
              Edit Floor Plan
            </button>
          )}
        </div>
      </header>
      <div className="desk-phone-switch" role="tablist" aria-label="Reception panes" ref={tabSwitchRef}>
        <span className="desk-tab-ink" aria-hidden="true" />
        <button type="button" role="tab" aria-selected={phonePane === "floor" && floorView === "floor"} onClick={() => { setPhonePane("floor"); setFloorView("floor"); }}>Floor plan</button>
        <button type="button" role="tab" aria-selected={phonePane === "tables"} onClick={() => setPhonePane("tables")}>Tables</button>
        <button type="button" role="tab" aria-selected={phonePane === "list"} onClick={() => setPhonePane("list")}>Booking list</button>
        <button type="button" role="tab" aria-selected={phonePane === "floor" && floorView === "timeline"} onClick={() => { setPhonePane("floor"); setFloorView("timeline"); }}>Timeline</button>
        <button type="button" role="tab" aria-selected={phonePane === "floor" && floorView === "pacing"} onClick={() => { setPhonePane("floor"); setFloorView("pacing"); }}>Pacing</button>
        <button type="button" className="desk-add" aria-label="Add guest" onClick={() => setAddMenu(true)}>+</button>
      </div>
      <div className="desk-body" data-phone-pane={phonePane} style={wide ? { gridTemplateColumns: `minmax(320px, ${Math.max(listWidth, 40)}%) 8px minmax(0, 1fr)` } : undefined}>
        <aside className="desk-list" aria-label="Reservations">
          {GROUPS.map(([id, label, match]) => {
            const rows = visibleReservations.filter(match);
            const covers = coversOf(rows);
            const open = groupIsOpen(id, rows);
            return (
              <section key={id}>
                <button
                  type="button"
                  className="desk-group"
                  aria-expanded={open}
                  onClick={() => setOpenGroups((prev) => ({ ...prev, [id]: !open }))}
                >
                  <span className="desk-caret" aria-hidden="true">{open ? "▾" : "▸"}</span>
                  <span>{label}</span>
                  <span className="desk-count">{rows.length}</span>
                  <span className="desk-covers">{id === "seated" && !rows.length ? "None seated" : covers == null ? "Covers unavailable" : `${covers} covers`}</span>
                </button>
                <div className="desk-group-body" data-open={open ? "1" : "0"}>
                  <ul>
                    {rows.map((reservation) => {
                      const table = state.tables.find((row) => row.id === reservation.tableId);
                      const guest = guestName(state, reservation.guestId);
                      const visitLabel = reservation.status === "completed" ? "Left" : statusLabel(reservation.status);
                      return (
                        <li key={reservation.id}>
                          <button
                            type="button"
                            className="desk-row"
                            aria-label={`${guest} · ${reservation.partySize} · ${visitLabel}`}
                            aria-pressed={selectedReservationId === reservation.id}
                            onClick={() => {
                              setSelectedReservationId(reservation.id);
                              setProfileId(reservation.guestId);
                              setDrawer(true);
                            }}
                            onPointerDown={(event) => {
                              if (["booked", "arrived"].includes(reservation.status)) {
                                beginDrag(event, { kind: "seat", reservationId: reservation.id });
                              }
                            }}
                          >
                            <span className="desk-time">{reservation.time}</span>
                            <strong>{guest}</strong>
                            <span className="desk-party">{reservation.partySize}</span>
                            <span className="desk-source">{reservation.source === "walk-in" ? "Walk-in" : reservation.source === "booking" ? "Booking" : "Source not recorded"}</span>
                            <span className="desk-table">{table ? table.label : "—"}</span>
                            <span className={`desk-pill desk-pill-${reservation.status}`}>{visitLabel}</span>
                            {reservation.status === "arrived" && guestRecord(state, reservation.guestId)?.vip === true && (
                              <span className="desk-pill" data-testid="vip-arrival">VIP arrival</span>
                            )}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </section>
            );
          })}
          <section aria-label="Screen-only waiting list">
            <button type="button" className="desk-group" aria-expanded={waitOpen} onClick={() => setWaitOpen((value) => !value)}>
              <span className="desk-caret" aria-hidden="true">{waitOpen ? "▾" : "▸"}</span>
              <span>Waiting list</span>
              <span className="desk-count">{(state.developmentDatabase ? state.waitlist || [] : screen.waitlist).length}</span>
              <span className="desk-covers">{coversOf((state.developmentDatabase ? state.waitlist || [] : screen.waitlist).map((row) => ({ partySize: row.partySize }))) ?? "Covers unavailable"} covers</span>
            </button>
            {waitOpen && (
              <div>
                <p>{state.developmentDatabase ? "Local development waitlist. Estimate only, not a guaranteed table." : "Screen only · not a reservation"}</p>
                <form onSubmit={addWait}>
                  <label>
                    Waiting list name
                    <input value={waitName} onChange={(event) => setWaitName(event.target.value)} />
                  </label>
                  <label>
                    Waiting list party size
                    <input inputMode="numeric" value={waitParty} onChange={(event) => setWaitParty(event.target.value)} />
                  </label>
                  <button type="submit">Add to waiting list</button>
                </form>
                <ul>
                  {(state.developmentDatabase ? state.waitlist || [] : screen.waitlist).map((entry) => (
                    <li key={entry.id}>
                      <span>{entry.name} · party of {entry.partySize}</span>
                      {state.developmentDatabase ? (
                        <>
                          <WaitlistPriorityControl entry={entry} priority={priorityFor(entry)} onSave={(decision) => savePriority(entry, decision)} />
                          <button type="button" disabled={entry.status !== "waiting"} onClick={() => dispatch("bookWaitlist", { id: entry.id, date: serviceDate, time: "19:30" }, `${entry.name} is booked from the waitlist. The table is not guaranteed until seated.`)}>Book from waiting list</button>
                          <button type="button" disabled={entry.status !== "waiting" || mapService?.status !== "open"} onClick={() => dispatch("seatWaitlist", { id: entry.id, tableId: mapService.id }, `${entry.name} is seated from the waitlist.`)}>Seat on selected table</button>
                          <button type="button" disabled={entry.status !== "waiting"} onClick={() => dispatch("cancelWaitlist", { id: entry.id }, `${entry.name} was removed from the waitlist.`)}>Cancel wait</button>
                        </>
                      ) : (
                        <button type="button" onClick={() => bookWait(entry)}>Book from waiting list</button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </section>
          <section aria-label="Guests on this branch">
            {state.guests.length === 0 && <p>No guests yet.</p>}
            {state.guests.length > 0 && guests.length === 0 && <p>No matching guest on this branch.</p>}
            {guests.length > 0 && (
              <details>
                <summary>Guest directory</summary>
                <ul>
                  {guests.map((guest) => (
                    <li key={guest.id}>
                      <button type="button" onClick={() => { setProfileId(guest.id); setDrawer(true); }}>{guest.name}</button>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        </aside>
        <div
          className="desk-resize"
          role="separator"
          aria-orientation="vertical"
          aria-label="Resize reservation list"
          onPointerDown={(event) => {
            const body = event.currentTarget.parentElement;
            const bounds = body.getBoundingClientRect();
            const startX = event.clientX;
            const start = listWidth;
            function move(ev) {
              const next = start + ((ev.clientX - startX) / bounds.width) * 100;
              setListWidth(Math.min(46, Math.max(22, next)));
            }
            function up() {
              window.removeEventListener("pointermove", move);
              window.removeEventListener("pointerup", up);
            }
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", up);
          }}
        />
        {phonePane === "tables" && (
          <section className="desk-table-list" aria-label="Table list">
            {(state.tables || []).filter((row) => row.active !== false && !row.removed).map((row) => (
              <button
                key={row.id}
                type="button"
                className="desk-table-choice"
                aria-label={`Table ${row.label} ${row.status === "open" ? "Free" : row.status === "occupied" || row.status === "combined" ? "Occupied" : row.status === "assigned" ? "Assigned" : row.status === "cleaning" ? "Cleaning" : "Status not recorded"}`}
                aria-pressed={selectedTableId === row.id}
                onClick={() => {
                  chooseTable(row.label);
                  setPhonePane("floor");
                  setFloorView("floor");
                }}
              >
                <strong>Table {row.label}</strong>
                <span>{row.status === "open" ? "Free" : row.status === "occupied" || row.status === "combined" ? "Occupied" : row.status === "assigned" ? "Assigned" : row.status === "cleaning" ? "Cleaning" : "Status not recorded"}</span>
              </button>
            ))}
          </section>
        )}
        <section className="desk-floor" aria-label="Restaurant floor">
          <div className="desk-overview" aria-label="Reception overview">
            <span>Seated {state.reservations.filter((row) => row.status === "seated").length}</span>
            <span>Occupied tables {state.tables.filter((row) => !row.removed && (row.status === "occupied" || row.status === "combined")).length}</span>
            <span>Upcoming {visibleReservations.filter((row) => row.status === "booked").length}</span>
            <span>Booked covers {coverSum(visibleReservations.filter((row) => row.status === "booked"))}</span>
            <span>Waiting {(state.developmentDatabase ? state.waitlist || [] : screen.waitlist).length}</span>
            <span>Available tables {state.tables.filter((row) => !row.removed && row.status === "open" && !floorPhase(row, state.reservations)).length}</span>
          </div>
          <div className="desk-floor-tools">
            {((selectedReservation && ["booked", "arrived", "seated"].includes(selectedReservation.status)) || seatedSession) && (
              <>
                {!multiMode && ((seatPrompt || seatPickIds.length > 0) && selectedReservation && ["booked", "arrived"].includes(selectedReservation.status) ? (
                  <>
                    <button type="button" className="svc-primary desk-seat-here" disabled={!canSeat} onClick={confirmSeatHere}>
                      Seat here
                    </button>
                    <button type="button" onClick={cancelSelection}>Cancel seat</button>
                    <p className="desk-mode">
                      {seatTargets.map((row) => row.label).join(" + ")}
                      {" · "}Party {selectedReservation?.partySize ?? "—"}
                      {" · "}{seatFit.seats == null ? "Seats unverified" : `${seatFit.seats} seats`}
                    </p>
                  </>
                ) : (
                  <button type="button" disabled={!canSeat} onClick={() => seatOn(mapService)}>Seat on selected table</button>
                ))}
                {!multiMode && (
                  <button
                    type="button"
                    disabled={!selectedReservation || !["booked", "arrived"].includes(selectedReservation.status)}
                    onClick={beginMultiSeat}
                  >
                    Multi-table seat
                  </button>
                )}
                <button type="button" disabled={!seatedSession || multiMode} onClick={move}>Move</button>
                {!multiMode && <button type="button" disabled={!seatedSession} onClick={beginCombine}>Combine tables</button>}
                <button type="button" disabled={selectedReservation?.status !== "seated"} onClick={markLeft}>Left</button>
              </>
            )}
            <label className="desk-turnover">
              Turnover
              <select aria-label="Turnover" value={turnover} onChange={(event) => chooseTurnover(event.target.value)}>
                <option value="immediate">Immediate release</option>
                <option value="cleaning">Cleaning required</option>
              </select>
            </label>
            {state.developmentDatabase && mapService?.status === "cleaning" && (
              <button type="button" onClick={() => dispatch("setTableHold", [mapService.id, null], `Table ${mapService.label} is available again.`)}>Cleaning done</button>
            )}
            {state.reservations.some((row) => row.status === "seated") && (
              <button type="button" onClick={() => onRole("waiter")}>Continue to waiter</button>
            )}
          </div>
          {inventory.counted > 0 && (
            <p className="desk-mode">{coverInventoryLine(inventory, state.tables)}</p>
          )}
          {mode === "move" && <p className="desk-mode">Choose the destination table.</p>}
          {khobar ? (
            <>
              <div className="desk-floors" role="group" aria-label="Reception view">
                <button type="button" aria-pressed={floorView === "floor"} onClick={() => setFloorView("floor")}>Floor</button>
                <button type="button" aria-pressed={floorView === "timeline"} onClick={() => setFloorView("timeline")}>Timeline</button>
                <button type="button" aria-pressed={floorView === "pacing"} onClick={() => setFloorView("pacing")}>Pacing</button>
              </div>
              {deskNotice && <p role="status"><DrawnCheck show={confirmationDrawn(deskNotice)} />{deskNotice}</p>}
              {floorView === "timeline" ? (
                <ReceptionTimeline state={state} reservations={visibleReservations} shift={shift} onMoveTime={moveReservationTime} />
              ) : floorView === "pacing" ? (
                <ReceptionPace state={state} reservations={visibleReservations} periods={namedPeriods} onCreatePeriod={createPeriod} />
              ) : (
              <>
              <ServiceFloor
                state={state}
                layout={layout}
                selectedLabel={activeLabel}
                hotLabel={drag?.over || null}
                pickedLabels={pickedLabels}
                combinePick={multiMode}
                onSelect={chooseTable}
                onPullGuest={(label, x, y) => {
                  const hit = document.elementFromPoint(x, y);
                  const dest = hit?.closest?.("[data-label]")?.getAttribute("data-label");
                  if (dest) dropRef.current({ kind: "move", from: label }, dest);
                }}
              />
              </>
              )}
            </>
          ) : (
            <p>This branch uses its own service tables. The Khobar floor stays on Khobar.</p>
          )}
          {liveCovers.parties > 0 && <p className="svc-sr">{liveCovers.covers} covers seated</p>}
        </section>
      </div>
      {addMenu && (
        <div className="desk-shade" onClick={() => setAddMenu(false)}>
          <div className="desk-modal desk-sheet" role="dialog" aria-label="Add guest" onClick={(event) => event.stopPropagation()}>
            <header className="desk-modal-head">
              <h2>Add guest</h2>
              <button type="button" className="desk-icon" onClick={() => setAddMenu(false)} aria-label="Dismiss">×</button>
            </header>
            <div className="desk-sheet-actions">
              <button type="button" className="svc-primary" aria-label="Walk in" onClick={() => openDraft("walk")}>Add walk-in</button>
              <button type="button" onClick={() => openDraft("book")}>Add reservation</button>
            </div>
          </div>
        </div>
      )}
      {tableSheet && (
        <div className="desk-shade" onClick={() => setTableSheet(null)}>
          <div className="desk-modal desk-sheet" role="dialog" aria-label={`Table ${tableSheet.label}`} onClick={(event) => event.stopPropagation()}>
            <header className="desk-modal-head">
              <h2>Table {tableSheet.label}</h2>
              <button type="button" className="desk-icon" onClick={() => setTableSheet(null)} aria-label="Dismiss">×</button>
            </header>
            <p>Seat a waiting guest, or add a walk-in.</p>
            <div className="desk-sheet-list">
              {waitingGuests().length === 0 && <p>No booking or waiting guest is ready.</p>}
              {waitingGuests().map((reservation) => (
                <button
                  key={reservation.id}
                  type="button"
                  onClick={() => seatWaitingGuest(reservation, state.tables.find((row) => row.id === tableSheet.id))}
                >
                  {guestName(state, reservation.guestId)} · {reservation.partySize} · {reservation.time} · {statusLabel(reservation.status)}
                </button>
              ))}
            </div>
            <div className="desk-sheet-actions">
              <button type="button" className="svc-primary" aria-label="Walk in" onClick={() => openDraft("walk", tableSheet.id)}>Add walk-in</button>
              <button type="button" onClick={() => setTableSheet(null)}>Close</button>
            </div>
          </div>
        </div>
      )}
      {draft && (
        <div className="desk-shade">
          <div className="desk-modal" role="dialog" aria-label={draft === "walk" ? "Walk in" : "Add reservation"}>
            <form onSubmit={submitDraft}>
              <header className="desk-modal-head">
                <h2>{draft === "walk" ? "Add walk-in" : "Add reservation"}</h2>
                <button type="button" className="desk-icon" onClick={() => { setDraft(null); setPendingSeatTableId(null); }} aria-label="Dismiss">×</button>
              </header>
              <div className="desk-modal-scroll">
              <p className="desk-field-label" id="party-size-label">Party size</p>
              {inventory.counted > 0 && inventory.counted >= state.tables.filter((row) => !row.removed && row.active !== false).length && (
                <p>{coverInventoryLine(inventory, state.tables)}</p>
              )}
              <div className="desk-pills" role="group" aria-labelledby="party-size-label">
                {["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"].map((size) => (
                  <button
                    key={size}
                    type="button"
                    className="desk-party-btn"
                    aria-pressed={partySize === size}
                    onClick={() => selectPartySize(size)}
                  >
                    {size}
                  </button>
                ))}
                <button
                  type="button"
                  className="desk-party-btn"
                  aria-pressed={Number(partySize) > 12}
                  onClick={selectLargeParty}
                >
                  12+
                </button>
              </div>
              {Number(partySize) > 12 && (
                <label>
                  Guests (13 or more)
                  <input
                    inputMode="numeric"
                    aria-label="Guests 13 or more"
                    value={largeParty || partySize}
                    onChange={(event) => {
                      const raw = event.target.value.replace(/[^\d]/g, "");
                      setLargeParty(raw);
                      const next = Number(raw);
                      if (Number.isFinite(next) && next > 12) setPartySize(String(next));
                    }}
                  />
                </label>
              )}
              <label>
                First name
                <input aria-label="Guest name" value={name} onChange={(event) => setName(event.target.value)} onBlur={() => setFieldErrors((prev) => ({ ...prev, name: name.trim() ? "" : "Enter a first name." }))} autoComplete="given-name" placeholder="First name" />
                {fieldErrors.name && <span className="desk-field-error">{fieldErrors.name}</span>}
              </label>
              <label>
                Last name
                <input aria-label="Last name" value={lastName} onChange={(event) => setLastName(event.target.value)} autoComplete="family-name" placeholder="Optional" />
              </label>
              {draft === "walk" && (
                <>
                  <label>
                    Phone
                    <input value={phone} onChange={(event) => applyPhone(event.target.value)} inputMode="tel" autoComplete="tel" placeholder="Matches an existing guest" />
                  </label>
                  <details className="desk-more">
                    <summary>More details</summary>
                  <div className="desk-split">
                    <label>
                      Area
                      <select value={area} onChange={(event) => setArea(event.target.value)}>
                        {AREAS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                      </select>
                    </label>
                    <label>
                      Shift
                      <select aria-label="Walk-in shift" value={shiftId} onChange={(event) => setShiftId(event.target.value)}>
                        {shifts.map((row) => <option key={row.id} value={row.id}>{row.label}</option>)}
                      </select>
                    </label>
                  </div>
                  <p className="desk-field-label">Duration</p>
                  <div className="desk-pills" role="group" aria-label="Duration">
                    {DURATIONS.map((minutes) => (
                      <button key={minutes} type="button" aria-pressed={duration === minutes} onClick={() => setDuration(minutes)}>{minutes} min</button>
                    ))}
                  </div>
                  <p className="desk-field-label">Tags</p>
                  <div className="desk-pills" role="group" aria-label="Tags">
                    {TAGS.map((tag) => (
                      <button
                        key={tag}
                        type="button"
                        aria-pressed={tags.includes(tag)}
                        onClick={() => setTags((current) => (current.includes(tag) ? current.filter((row) => row !== tag) : [...current, tag]))}
                      >
                        {tag}
                      </button>
                    ))}
                  </div>
                  <p className="desk-field-label">Perks</p>
                  <div className="desk-pills" role="group" aria-label="Perks">
                    {PERKS.map((item) => (
                      <button key={item} type="button" aria-pressed={perk === item} onClick={() => setPerk((current) => (current === item ? "" : item))}>{item}</button>
                    ))}
                  </div>
                  <label>
                    Notes
                    <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={3} />
                  </label>
                  <p className="desk-screen-note">Duration, tags, notes, and perks stay on this screen. A matching phone reuses the guest. Last name is optional.</p>
                  </details>
                </>
              )}
              {draft === "book" && (
                <>
                  <label>
                    Reservation date
                    <input type="date" aria-label="Reservation date" value={draftDate} onChange={(event) => setDraftDate(event.target.value)} />
                  </label>
                  <p className="desk-field-label">Service · {shift.label}</p>
                  <div className="desk-pills" role="group" aria-label="Reservation time">
                    {serviceSlots().filter((slot) => slot >= shift.start && slot <= shift.end).map((slot) => (
                      <button key={slot} type="button" aria-pressed={time === slot} onClick={() => setTime(slot)}>{slot}</button>
                    ))}
                  </div>
                  <label>
                    Other time
                    <input aria-label="Reservation time override" value={time} onChange={(event) => setTime(event.target.value)} onBlur={() => setFieldErrors((prev) => ({ ...prev, time: /^\d{2}:\d{2}$/.test(time) ? "" : "Enter a time as HH:MM." }))} placeholder="HH:MM" />
                    {fieldErrors.time && <span className="desk-field-error">{fieldErrors.time}</span>}
                  </label>
                  <label>
                    Phone
                    <input aria-label="Reservation phone" value={phone} onChange={(event) => applyPhone(event.target.value)} inputMode="tel" autoComplete="tel" placeholder="Name or phone of an existing guest" />
                  </label>
                  {phone.trim().length >= 2 && (
                    <ul className="svc-list">
                      {state.guests.filter((guest) => {
                        const needle = phone.trim().toLowerCase();
                        return guest.name.toLowerCase().includes(needle) || String(guest.phone || "").includes(needle);
                      }).slice(0, 5).map((guest) => (
                        <li key={guest.id}>
                          <button type="button" onClick={() => {
                            const parts = String(guest.name || "").trim().split(/\s+/);
                            setName(parts[0] || "");
                            setLastName(parts.slice(1).join(" "));
                            if (guest.phone) setPhone(String(guest.phone));
                          }}>{guest.name}{guest.phone ? ` · ${guest.phone}` : ""}</button>
                        </li>
                      ))}
                    </ul>
                  )}
                  <label>
                    Area
                    <select aria-label="Area preference" value={area} onChange={(event) => setArea(event.target.value)}>
                      {AREAS.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select>
                  </label>
                  <div className="desk-pills" role="group" aria-label="Occasion">
                    {TAGS.map((tag) => (
                      <button key={tag} type="button" aria-pressed={tags.includes(tag)} onClick={() => setTags((current) => (current.includes(tag) ? current.filter((row) => row !== tag) : [...current, tag]))}>{tag}</button>
                    ))}
                  </div>
                  <label>
                    Notes, allergies, and special requirements
                    <textarea aria-label="Reservation notes" value={note} onChange={(event) => setNote(event.target.value)} rows={3} />
                  </label>
                  <p className="desk-screen-note">Times follow the selected service. Area, occasion, and notes stay with this reservation card. No message is sent to the guest.</p>
                </>
              )}
              </div>
              <div className="desk-modal-actions">
                {draft === "walk" ? (
                  <>
                    <button type="button" className="svc-primary" onClick={() => saveWalk("seat")}>Seat now</button>
                    <button type="submit">Add walk-in</button>
                    <button type="button" onClick={() => saveWalk("wait")}>Add to waitlist</button>
                  </>
                ) : (
                  <button type="submit" className="svc-primary">Create reservation</button>
                )}
                <button type="button" onClick={() => { setDraft(null); setPendingSeatTableId(null); }}>Close</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {drawer && (selectedReservation || history?.ok) && (
        <aside className="desk-drawer" role="region" aria-label="Guest profile">
          <header className="desk-drawer-head">
            <div>
              <p className="desk-kicker">{selectedReservation ? statusLabel(selectedReservation.status) : "Guest"}</p>
              <h2>{selectedReservation ? guestName(state, selectedReservation.guestId) : history?.profile?.name}</h2>
            </div>
            <button type="button" className="desk-icon" onClick={() => setDrawer(false)} aria-label="Close details">×</button>
          </header>
          {selectedReservation && (
            <>
              <dl className="desk-facts">
                {!["booked", "arrived"].includes(selectedReservation.status) && <div><dt>Time</dt><dd>{selectedView?.time || "Time not recorded"}</dd></div>}
                {!["booked", "arrived"].includes(selectedReservation.status) && <div><dt>Duration</dt><dd>{Number.isInteger(selectedView?.durationMinutes) ? `${selectedView.durationMinutes} min` : "Not recorded"}</dd></div>}
                {!["booked", "arrived"].includes(selectedReservation.status) && <div><dt>Date</dt><dd>{selectedReservation.date || serviceDate}</dd></div>}
                {!["booked", "arrived"].includes(selectedReservation.status) && <div><dt>Covers</dt><dd>{selectedReservation.partySize}</dd></div>}
                <div><dt>Table</dt><dd>{assignedTable(state, selectedReservation) ? assignedTable(state, selectedReservation).label : "No table"}</dd></div>
                <div><dt>Area</dt><dd>{assignedTable(state, selectedReservation)?.floorId || areaName || "Area follows the table"}</dd></div>
                <div><dt>Status</dt><dd>{statusLabel(selectedReservation.status)}</dd></div>
                {guestRecord(state, selectedReservation.guestId)?.phone ? <div><dt>Phone</dt><dd>{guestRecord(state, selectedReservation.guestId).phone}</dd></div> : null}
                {selectedReservation.status === "arrived" && guestRecord(state, selectedReservation.guestId)?.vip === true ? <div><dt>VIP arrival</dt><dd>Arrived</dd></div> : null}
                {guestRecord(state, selectedReservation.guestId)?.allergies ? <div><dt>Allergies</dt><dd>{guestRecord(state, selectedReservation.guestId).allergies}</dd></div> : null}
                {guestRecord(state, selectedReservation.guestId)?.notes ? <div><dt>Notes</dt><dd>{guestRecord(state, selectedReservation.guestId).notes}</dd></div> : null}
                {seatedSession?.seatedAt ? <div><dt>Seated</dt><dd>{new Date(seatedSession.seatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</dd></div> : null}
                {seatedSession?.combinedTableIds?.length ? <div><dt>Combined</dt><dd>{seatedSession.combinedTableIds.map((id) => state.tables.find((row) => row.id === id)?.label).filter(Boolean).join(", ")}</dd></div> : null}
                {seatedSession ? <div><dt>Order</dt><dd>{orderStatus(state, seatedSession.id)}</dd></div> : null}
                {seatedSession ? <div><dt>Bill</dt><dd>{billStatus(state, seatedSession.id)}</dd></div> : null}
              </dl>
              <p className="svc-sr">{selectedReservation.time} · {selectedReservation.date || serviceDate}</p>
              <p className="svc-sr">Party of {selectedReservation.partySize} · {statusLabel(selectedReservation.status)}</p>
              <p className="svc-sr">{assignedTable(state, selectedReservation) ? `Table ${assignedTable(state, selectedReservation).label}` : "No table"}</p>
              {mapService && selectedReservation && mapService.capacity === "unverified" && ["booked", "arrived"].includes(selectedReservation.status) && (
                <p className="desk-quiet">Seat count is not verified.</p>
              )}
              {tooBig && (
                <p>
                  Party of {selectedReservation.partySize} is larger than this table&apos;s {mapService.maxSeats} seats.
                  Use Multi-table seat and pick more open tables.
                </p>
              )}
              {seatTargets.length > 1 && selectedReservation && ["booked", "arrived"].includes(selectedReservation.status) && (
                <p>
                  Selected {seatTargets.map((row) => row.label).join(" + ")}
                  {seatFit.seats != null ? ` · ${seatFit.seats} covers` : ""}
                  {seatFit.fits ? " · fits this party" : " · still short of this party"}
                </p>
              )}
              <div className="desk-edit-group">
                <StayDetailsEditor
                  reservation={selectedView}
                  onSaveDuration={(minutes) => saveDuration(selectedReservation, minutes)}
                  onSaveSource={(source) => saveSource(selectedReservation, source)}
                  onSaveReservation={(change) => dispatch("updateReservation", {
                    id: selectedReservation.id,
                    partySize: change.partySize,
                    date: change.date,
                    time: change.time,
                  }, "Reservation updated.")}
                />
              </div>
              {seating?.ok && ["booked", "arrived"].includes(selectedReservation.status) && (
                <section aria-label="Suggested tables">
                  <h3>Suggested tables</h3>
                  {seating.recommendations.length === 0 && !combos?.combos?.length && (
                    <p className="desk-quiet">No single open table is suggested for this party.</p>
                  )}
                  {seating.recommendations.slice(0, 3).map((row) => (
                    <button key={row.tableId} type="button" onClick={() => chooseTable(row.label)}>
                      Suggest {row.label}. {row.because}
                    </button>
                  ))}
                  {combos?.combos?.slice(0, 3).map((row) => (
                    <button
                      key={row.tableIds.join("-")}
                      type="button"
                      onClick={() => {
                        setSeatPickIds(row.tableIds);
                        setSeatPrompt({
                          reservationId: selectedReservation.id,
                          tableId: row.tableIds[0],
                          label: row.labels[0],
                        });
                        setMode("seatPick");
                        setSelectedLabel(row.labels[0]);
                        setSelectedTableId(row.tableIds[0]);
                      }}
                    >
                      {row.because}
                    </button>
                  ))}
                </section>
              )}
              {walkCard && (
                <div className="desk-card-note">
                  <p>On this screen only.</p>
                  {walkCard.phone ? <p>Phone {walkCard.phone}</p> : null}
                  {walkCard.duration ? <p>Duration {walkCard.duration} min</p> : null}
                  {walkCard.tags?.length ? <p>Tags {walkCard.tags.join(", ")}</p> : null}
                  {walkCard.perk ? <p>Perk {walkCard.perk}</p> : null}
                  {walkCard.note ? <p>Notes {walkCard.note}</p> : null}
                </div>
              )}
              {["booked", "arrived", "seated"].includes(selectedReservation.status) && <div className="desk-drawer-actions">
                {selectedReservation.status === "booked" && (
                  <button type="button" onClick={() => dispatch("markArrived", selectedReservation.id, "Guest arrived. Choose a table to seat them.")}>Mark arrived</button>
                )}
                {["booked", "arrived"].includes(selectedReservation.status) && (
                  <button
                    type="button"
                    className={(seatPrompt && seatPrompt.reservationId === selectedReservation.id) || seatPickIds.length ? "svc-primary desk-seat-here" : undefined}
                    disabled={!canSeat}
                    onClick={() => (seatPrompt || seatPickIds.length ? confirmSeatHere() : seatOn(mapService))}
                  >
                    {seatTargets.length > 1
                      ? `Seat on ${seatTargets.map((row) => row.label).join(" + ")}`
                      : seatPrompt && seatPrompt.reservationId === selectedReservation.id
                        ? `Confirm table ${seatPrompt.label}`
                        : "Seat this party"}
                  </button>
                )}
                {!multiMode && ["booked", "arrived"].includes(selectedReservation.status) && (
                  <button type="button" onClick={beginMultiSeat}>Multi-table seat</button>
                )}
                {selectedReservation.status === "seated" && (
                  <button type="button" disabled={!seatedSession || multiMode} onClick={move}>Move table</button>
                )}
                {!multiMode && selectedReservation.status === "seated" && (
                  <button type="button" disabled={!seatedSession} onClick={beginCombine}>Combine tables</button>
                )}
                {selectedReservation.status === "seated" && (
                  <button type="button" onClick={markLeft}>Left</button>
                )}
                {["booked", "arrived"].includes(selectedReservation.status) && (
                  <button type="button" onClick={() => dispatch("cancelReservation", selectedReservation.id, "Reservation cancelled.")}>Cancel reservation</button>
                )}
                {["booked", "arrived"].includes(selectedReservation.status) && (
                  <button type="button" onClick={() => dispatch("markNoShow", selectedReservation.id, "Reservation marked as a no-show.")}>Mark no-show</button>
                )}
              </div>}
            </>
          )}
          {!history?.ok && <p>Select a guest.</p>}
          {history?.ok && (
            <section>
              <h3>Visits</h3>
              <p>{history.profile.name} · {history.profile.branchId}</p>
              {profileGuest?.phone ? <p>Phone {profileGuest.phone}</p> : null}
              <p>{history.profile.visits ? `${history.profile.visits} closed visits on this branch` : "No closed visits on this branch."}</p>
            </section>
          )}
          {(profileGuest || selectedReservation) && (
            <>
              <GuestProfileEditor
                guest={profileGuest || guestRecord(state, selectedReservation.guestId)}
                role={role}
                intelligence={intelligence}
                onNotice={say}
              />
              <MergeGuestsForm guests={state.guests} role={role} intelligence={intelligence} onNotice={say} />
            </>
          )}
        </aside>
      )}
      {combineOffer && (
        <div className="desk-shade">
          <div className="desk-modal" role="dialog" aria-label="Choose custom combination">
            <h2>Choose custom combination</h2>
            <p>Join table {combineOffer.fromLabel} with table {combineOffer.toLabel}. Orders, the bill, and the kitchen ticket stay on one dining session.</p>
            <div className="desk-modal-actions">
              <button type="button" className="svc-primary" onClick={confirmCombine}>Custom combination</button>
              <button type="button" onClick={confirmMoveInstead}>Move party instead</button>
              <button type="button" onClick={() => setCombineOffer(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
      {multiMode && (
        <div className="desk-combine-bar" role="region" aria-label="Table selection">
          <p>
            {pickedLabels.length ? `Tables ${pickedLabels.join(", ")}` : "No tables selected"}
            {` · ${pickedLabels.length} selected`}
            {verifiedCovers != null ? ` · ${verifiedCovers} seats` : ""}
          </p>
          <button
            type="button"
            className="svc-primary"
            disabled={mode === "join" ? joinIds.length < 1 : seatPickIds.length < 1 || !seatFit.fits}
            onClick={confirmSelection}
          >
            Combine tables
          </button>
          <button type="button" onClick={cancelSelection}>Cancel</button>
        </div>
      )}
      {drag && (
        <div className="desk-ghost" style={{ left: drag.x, top: drag.y }}>
          {drag.over ? `Onto ${drag.over}` : "Drag to a table"} · {drag.kind === "move" ? `Move ${drag.from}` : "Seat guest"}
        </div>
      )}
      {khobar && state.tables.some((table) => !(layout?.tables || KHOBAR_TABLES).some((row) => row.label === table.label)) && (
        <p className="svc-sr">A service table is outside the photographed floor.</p>
      )}
    </div>
  );
}

function coverSum(rows) {
  if (!rows.length) return 0;
  if (rows.some((row) => !Number.isFinite(Number(row.partySize)))) return "unavailable";
  return rows.reduce((sum, row) => sum + Number(row.partySize), 0);
}

function guestRecord(state, guestId) {
  return state.guests.find((row) => row.id === guestId) || null;
}

function orderStatus(state, sessionId) {
  const order = state.orders.find((row) => row.sessionId === sessionId);
  if (!order) return "No order";
  const open = (order.items || []).filter((item) => !["served", "cancelled"].includes(item.status)).length;
  if (!order.items?.length) return "Open, no items";
  return open ? `${open} not served` : "Served";
}

function billStatus(state, sessionId) {
  const bill = state.bills.find((row) => row.sessionId === sessionId && !row.partId);
  if (!bill) return "No bill";
  const balance = Number.isFinite(bill.outstanding) ? ` · ${bill.outstanding} SAR outstanding` : "";
  return `${statusLabel(bill.status)}${balance}`;
}

function formatDeskDate(value) {
  const [year, month, day] = String(value || "").split("-").map(Number);
  if (!year || !month || !day) return value || "Date unavailable";
  return new Date(year, month - 1, day).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
}

function matchesShift(reservation, shift) {
  if (["arrived", "seated"].includes(reservation.status)) return true;
  if (!shift?.start || !shift?.end) return true;
  return reservation.time >= shift.start && reservation.time <= shift.end;
}

function nextDraftTime(currentTime, shift) {
  const current = formatServiceTime(new Date(currentTime));
  const slots = serviceSlots().filter((slot) => !shift?.start || (slot >= shift.start && slot <= shift.end));
  return slots.find((slot) => slot >= current) || slots[0] || shift?.start || "19:30";
}

function matchesQuery(state, reservation, query) {
  if (!query) return true;
  return fuzzyMatch(guestName(state, reservation.guestId), query);
}

function assignedTable(state, reservation) {
  return state.tables.find((row) => row.id === reservation.tableId) || null;
}
