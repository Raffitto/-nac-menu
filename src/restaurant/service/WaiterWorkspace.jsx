import React, { useEffect, useMemo, useRef, useState } from "react";
import ServiceFloor from "./ServiceFloor";
import { activeLayout } from "./layoutDocument";
import {
  guestName,
  money,
  tableGroupLabel,
  openSessionForTable,
  orderForSession,
  reservationByTable,
  statusLabel,
  tableStatusLabel,
  ticketForOrder,
} from "./serviceShared";
import { presentLines, sectionGroups } from "./posCatalogue";
import DrawnCheck, { confirmationDrawn } from "./DrawnCheck";
import { serviceCourse } from "./khobarStationRoute";
import { stageOpenCheck, stagePreviousVisit } from "../pro/phase5";

const COURSE_PRESETS = ["Drinks", "Appetizers", "Mains", "Desserts"];

function recordedCourseName(item) {
  if (item?.course) return item.course;
  return "";
}

function pricedModifierText(modifiers) {
  return modifiers.map((modifier) => {
    const price = Number(modifier.price);
    if (Number.isFinite(price) && price !== 0) return `${modifier.name} ${price > 0 ? "+" : ""}${price} SAR`;
    return modifier.name;
  }).join(", ");
}

function courseGroups(courses, drafts, items) {
  const names = [...courses];
  drafts.forEach((row) => { if (row.course && !names.includes(row.course)) names.push(row.course); });
  items.forEach((item) => {
    const name = recordedCourseName(item);
    if (!names.includes(name)) names.push(name);
  });
  return names.map((name) => {
    const groupDrafts = drafts.filter((row) => row.course === name);
    const sent = items.filter((item) => recordedCourseName(item) === name);
    return { name, drafts: groupDrafts, sent, held: groupDrafts.some((row) => row.held) };
  }).filter((group) => group.drafts.length || group.sent.length);
}

function guestStatus(status) {
  if (status === "sent" || status === "queued" || status === "ordered" || status === "accepted") return "Sent";
  if (status === "preparing" || status === "assigned") return "Preparing";
  if (status === "ready") return "Ready";
  if (status === "served") return "Served";
  return statusLabel(status);
}

function CatalogueNotes({ menu }) {
  return (
    <>
      {menu.rejected === 1 && <p>1 catalogue line is incomplete and hidden.</p>}
      {menu.rejected > 1 && <p>{menu.rejected} catalogue lines are incomplete and hidden.</p>}
      {menu.unavailable === 1 && <p>1 catalogue line is unavailable.</p>}
      {menu.unavailable > 1 && <p>{menu.unavailable} catalogue lines are unavailable.</p>}
    </>
  );
}

function categoriesFrom(lines) {
  const map = new Map();
  lines.forEach((line) => {
    const id = String(line.categoryId || line.categoryName || "menu");
    const name = line.categoryName || "Menu";
    if (!map.has(id)) map.set(id, { id, name, count: 0, image: line.image || null });
    const row = map.get(id);
    row.count += 1;
    if (!row.image && line.image) row.image = line.image;
  });
  return [...map.values()];
}

function modifierGroups(line) {
  const groups = new Map();
  (line?.modifiers || []).forEach((modifier) => {
    const id = modifier.groupId || "addons";
    if (!groups.has(id)) {
      groups.set(id, {
        id,
        name: modifier.groupName || (modifier.required ? "Required" : "Add-ons"),
        required: modifier.required === true || Number(modifier.min) > 0,
        min: Number.isFinite(modifier.min) ? modifier.min : (modifier.required ? 1 : 0),
        max: Number.isFinite(modifier.max) ? modifier.max : 1,
        options: [],
      });
    }
    const group = groups.get(id);
    if (modifier.required) group.required = true;
    group.options.push(modifier);
  });
  return [...groups.values()];
}

function lineUnitPrice(line, selectedIds) {
  const chosen = (line.modifiers || []).filter((modifier) => selectedIds.includes(modifier.id));
  if (chosen.some((modifier) => modifier.priceStatus === "unverified" || !Number.isFinite(Number(modifier.price)))) return null;
  const extras = chosen.reduce((sum, modifier) => sum + Number(modifier.price), 0);
  return line.price + extras;
}

function groupsSatisfied(groups, selectedIds) {
  return groups.every((group) => {
    const picked = group.options.filter((option) => selectedIds.includes(option.id)).length;
    if (group.required || group.min > 0) return picked >= Math.max(1, group.min);
    return true;
  });
}

function ProductArt({ image, name }) {
  if (image) {
    return <img src={image} alt="" className="pos-art-img" loading="lazy" />;
  }
  return <span className="pos-art-fallback" aria-hidden="true">{String(name || "?").slice(0, 1)}</span>;
}

export default function WaiterWorkspace({ restaurant, dispatch, report, screen, setScreen, menu, onRole, layoutDoc }) {
  const state = restaurant.state;
  const layout = layoutDoc ? activeLayout(layoutDoc) : null;
  const khobar = state.branchId === "khobar";
  const [selectedId, setSelectedId] = useState(null);
  const [selectedLabel, setSelectedLabel] = useState(null);
  const [view, setView] = useState("floor");
  const [query, setQuery] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [shelf, setShelf] = useState("categories");
  const [drafts, setDrafts] = useState([]);
  const [keptSent, setKeptSent] = useState([]);
  const sentKeysRef = useRef(new Set());
  useEffect(() => {
    if (!state.developmentDatabase || !Array.isArray(state.orderDrafts)) return;
    setDrafts((prev) => {
      const remote = state.orderDrafts.filter((row) => !sentKeysRef.current.has(row.clientKey));
      const remoteKeys = new Set(remote.map((row) => row.clientKey));
      const localOnly = prev.filter((row) => row.clientKey && !remoteKeys.has(row.clientKey) && row.status === "draft" && !sentKeysRef.current.has(row.clientKey));
      return [...remote, ...localOnly];
    });
  }, [state.developmentDatabase, state.revision, state.orderDrafts]);
  const [sending, setSending] = useState(false);
  const [config, setConfig] = useState(null);
  const [sortMode, setSortMode] = useState("menu");
  const [sectionName, setSectionName] = useState("");
  const [course, setCourse] = useState("Appetizers");
  const [seat, setSeat] = useState("");
  const [courses, setCourses] = useState(COURSE_PRESETS);
  const [coverTable, setCoverTable] = useState(null);
  const [covers, setCovers] = useState("2");
  const [phonePane, setPhonePane] = useState("floor");

  const selected = state.tables.find((table) => table.id === selectedId)
    || state.tables.find((table) => table.label === selectedLabel && !table.removed)
    || null;
  const reservation = selected ? reservationByTable(state, selected.id) : null;
  const session = selected ? openSessionForTable(state, selected.id) : null;
  const order = session ? orderForSession(state, session.id) : null;
  const ticket = order ? ticketForOrder(state, order.id) : null;
  const canOpen = Boolean(selected && reservation && !session);
  const sessionDrafts = drafts.filter((row) => row.sessionId === session?.id);
  const storedKeys = new Set((order?.items || []).map((item) => item.clientKey).filter(Boolean));
  const pendingSent = keptSent.filter((row) => row.sessionId === session?.id && !storedKeys.has(row.clientKey));
  const sentItems = [...(order?.items || []), ...pendingSent];
  const sentPriced = sentItems.length > 0 && sentItems.every((item) => Number.isFinite(item.price));
  const sentTotal = sentPriced ? sentItems.reduce((sum, item) => sum + item.price, 0) : null;
  const draftTotal = sessionDrafts.reduce((sum, row) => sum + row.linePrice, 0);
  const running = (!sessionDrafts.length && !sentPriced)
    ? null
    : (sentTotal || 0) + draftTotal;

  const occupied = state.tables.filter((table) => ["assigned", "occupied", "combined"].includes(table.status) && !table.removed);
  const freeTables = state.tables.filter((table) => table.status === "open" && table.active !== false && !table.removed);
  const openTables = state.tables.filter((table) => table.status === "open" && !table.removed && table.active !== false);
  const categories = useMemo(() => categoriesFrom(menu.lines || []), [menu.lines]);
  const filtered = useMemo(() => presentLines(menu.lines || [], {
    categoryId,
    sectionName,
    query,
    sort: sortMode,
    dedupe: !categoryId,
  }), [menu.lines, categoryId, sectionName, query, sortMode]);
  const menuGroups = useMemo(
    () => (sortMode === "menu" && categoryId ? sectionGroups(filtered) : [{ name: "", lines: filtered }]),
    [filtered, sortMode, categoryId],
  );
  const showCategories = shelf === "categories" && !query.trim() && categories.length > 1;
  const posOpen = view === "pos" && selected;
  const configGroups = config ? modifierGroups(config.line) : [];
  const configReady = config
    ? Boolean(config.line.orderable && session && groupsSatisfied(configGroups, config.modifierIds) && Number.isFinite(lineUnitPrice(config.line, config.modifierIds)))
    : false;
  const unitPrice = config ? lineUnitPrice(config.line, config.modifierIds) : null;
  const configPrice = Number.isFinite(unitPrice) ? unitPrice * Math.max(1, config.quantity) : null;

  useEffect(() => {
    if (state.developmentDatabase || selectedId || selectedLabel) return;
    const first = occupied[0] || null;
    if (!first) return;
    setSelectedId(first.id);
    setSelectedLabel(first.label);
    setView("pos");
  }, [occupied, openTables, selectedId, selectedLabel, state.tables, state.developmentDatabase]);

  // Category/search/config state must survive restaurant sync + clock re-renders.
  // buildOrderMenu() rebuilds menu.lines every parent paint; never reset shelf from that.
  function resetMenuNavigation() {
    setQuery("");
    setConfig(null);
    if (categories.length <= 1) {
      setShelf("products");
      setCategoryId(categories[0]?.id || "");
    } else {
      setShelf("categories");
      setCategoryId("");
    }
  }

  function leavePos() {
    setView("floor");
    resetMenuNavigation();
  }

  function chooseTable(label) {
    const service = state.tables.find((row) => row.label === label && row.active !== false && !row.removed) || null;
    const tableChanged = label !== selectedLabel && service?.id !== selectedId;
    setSelectedLabel(label);
    setSelectedId(service ? service.id : null);
    if (tableChanged) resetMenuNavigation();
    else setConfig(null);
    const guest = service ? reservationByTable(state, service.id) : null;
    const open = service ? openSessionForTable(state, service.id) : null;
    if (service && guest && !open) {
      dispatch("openSession", service.id, "Dining session open. Menu is ready to punch.");
    }
    if (service && (guest || open || ["assigned", "occupied", "combined"].includes(service.status))) {
      setCoverTable(null);
      setView("pos");
      return;
    }
    if (service && service.status === "open") {
      setCoverTable(service);
      const cap = Number.isInteger(service.maxSeats) && service.maxSeats > 0 ? service.maxSeats : null;
      setCovers(cap ? String(Math.min(2, cap)) : "2");
    }
  }

  function openWalkIn(event) {
    event.preventDefault();
    if (!coverTable) return;
    const partySize = Number(covers);
    const cap = Number.isInteger(coverTable.maxSeats) && coverTable.maxSeats > 0 ? coverTable.maxSeats : null;
    if (!Number.isInteger(partySize) || partySize < 1 || (cap && partySize > cap)) {
      report(cap ? `Table ${coverTable.label} seats ${cap}.` : "Enter the number of covers.");
      return;
    }
    const result = dispatch("openWalkIn", { tableId: coverTable.id, partySize }, "Dining session open. Menu is ready to punch.");
    if (result?.ok === false) return;
    setSelectedId(coverTable.id);
    setSelectedLabel(coverTable.label);
    setCoverTable(null);
    setView("pos");
  }

  function openProduct(line) {
    if (!session) {
      report(reservation
        ? "Open the dining session before ordering."
        : "Host seats the guest before a session can open.");
      return;
    }
    const groups = modifierGroups(line);
    const requiredPick = {};
    groups.forEach((group) => {
      if ((group.required || group.min > 0) && group.max === 1 && group.options.length === 1) {
        requiredPick[group.options[0].id] = true;
      }
    });
    setConfig({
      line,
      quantity: 1,
      modifierIds: Object.keys(requiredPick),
      instructions: "",
    });
  }

  function toggleConfigModifier(group, optionId) {
    setConfig((prev) => {
      if (!prev) return prev;
      const selected = new Set(prev.modifierIds);
      const inGroup = group.options.map((option) => option.id);
      if (group.required && group.max === 1) {
        inGroup.forEach((id) => selected.delete(id));
        selected.add(optionId);
      } else if (selected.has(optionId)) {
        selected.delete(optionId);
      } else {
        if (group.max === 1) inGroup.forEach((id) => selected.delete(id));
        selected.add(optionId);
      }
      return { ...prev, modifierIds: [...selected] };
    });
  }

  function addDraft() {
    if (!config || !session || !configReady) return;
    const mods = (config.line.modifiers || []).filter((modifier) => config.modifierIds.includes(modifier.id));
    const unit = lineUnitPrice(config.line, config.modifierIds);
    const quantity = Math.max(1, Number(config.quantity) || 1);
    const entry = {
      id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      sessionId: session.id,
      itemId: config.line.itemId,
      name: config.line.name,
      quantity,
      modifierIds: config.modifierIds,
      modifiers: mods,
      instructions: config.instructions.trim(),
      course: serviceCourse(config.line.sectionName) || course,
      held: false,
      seat: /^[1-9]\d*$/.test(String(seat)) ? Number(seat) : null,
      unitPrice: unit,
      linePrice: unit * quantity,
      status: "draft",
      clientKey: `pos-${session.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
    setDrafts((prev) => [...prev, entry]);
    if (state.developmentDatabase) {
      dispatch("saveDraft", {
        id: entry.id,
        sessionId: entry.sessionId,
        clientKey: entry.clientKey,
        itemId: entry.itemId,
        name: entry.name,
        quantity: entry.quantity,
        modifierIds: entry.modifierIds,
        instructions: entry.instructions,
        course: entry.course,
        held: false,
        unitPrice: entry.unitPrice,
        seat: entry.seat,
      }, "Held on this check until you send it.");
    }
    setConfig(null);
    report(`${entry.name} added to the ticket. Send to kitchen when the round is ready.`);
  }

  function removeDraft(id) {
    const row = drafts.find((item) => item.id === id);
    setDrafts((prev) => prev.filter((item) => item.id !== id));
    if (state.developmentDatabase && row) {
      dispatch("deleteDraft", { sessionId: row.sessionId, clientKey: row.clientKey }, "Unsent item removed.");
    }
  }

  function catalogueProducts() {
    return (menu.lines || []).map((line) => {
      const major = Number(line.price);
      return {
        itemId: line.itemId,
        name: line.name,
        available: line.orderable !== false,
        unitMinor: Number.isFinite(major) ? Math.round(major * 100) : null,
        modifiers: (line.modifiers || []).map((modifier) => ({
          id: modifier.id,
          name: modifier.name,
          unitMinor: Number.isFinite(Number(modifier.price)) ? Math.round(Number(modifier.price) * 100) : null,
        })),
      };
    });
  }

  function sentLine(item) {
    const major = Number(item.price);
    return {
      itemId: item.itemId,
      name: item.name,
      quantity: item.quantity || 1,
      unitMinor: Number.isFinite(major) ? Math.round(major * 100) : null,
      modifiers: item.modifiers || [],
      instructions: item.instructions || "",
      course: item.courseSource === "recorded" ? item.course : null,
      status: item.status,
      orderId: order?.id || null,
    };
  }

  function stageRepeat(plan) {
    if (!session) return;
    if (!plan?.ok) {
      report(plan?.message || "That repeat was not staged.");
      return;
    }
    if (plan.confirmations?.length) {
      report(`${plan.confirmations[0].name} was not repeated. The current price differs from the earlier line.`);
      return;
    }
    if (!plan.staged?.length) {
      report("Nothing was repeated.");
      return;
    }
    const entries = plan.staged.map((row) => ({
      id: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      sessionId: session.id,
      itemId: row.itemId,
      name: row.name,
      quantity: row.quantity,
      modifierIds: (row.modifiers || []).map((modifier) => modifier.id),
      modifiers: row.modifiers || [],
      instructions: row.instructions || "",
      course: row.course || course,
      held: false,
      seat: Number.isInteger(row.seat) ? row.seat : (/^[1-9]\d*$/.test(String(seat)) ? Number(seat) : null),
      unitPrice: row.unitMinor / 100,
      linePrice: row.lineMinor / 100,
      status: "draft",
      clientKey: `pos-${session.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    }));
    setDrafts((prev) => [...prev, ...entries]);
    if (state.developmentDatabase) {
      entries.forEach((entry) => {
        dispatch("saveDraft", {
          id: entry.id,
          sessionId: entry.sessionId,
          clientKey: entry.clientKey,
          itemId: entry.itemId,
          name: entry.name,
          quantity: entry.quantity,
          modifierIds: entry.modifierIds,
          instructions: entry.instructions,
          course: entry.course,
          held: false,
          unitPrice: entry.unitPrice,
          seat: entry.seat,
        }, "Repeated onto the check. It is not sent until you send it.");
      });
    }
    const dropped = plan.droppedModifiers?.length
      ? ` ${plan.droppedModifiers.length} modifiers were left off because they have no current price.`
      : "";
    report(`Repeated onto the check. It is not sent until you send it.${dropped}`);
  }

  function repeatSent(item) {
    stageRepeat(stageOpenCheck({
      lines: [sentLine(item)],
      products: catalogueProducts(),
    }));
  }

  function repeatCheck() {
    stageRepeat(stageOpenCheck({
      lines: (order?.items || []).map(sentLine),
      products: catalogueProducts(),
    }));
  }

  function repeatEarlierVisit() {
    const guestId = reservation?.guestId || session?.guestId || null;
    const priorOrders = (state.orders || []).filter((row) => {
      const other = state.sessions.find((item) => item.id === row.sessionId);
      return other && guestId && other.guestId === guestId && other.id !== session?.id;
    });
    const plan = stagePreviousVisit({
      guestId,
      priorOrderIds: priorOrders.map((row) => row.id),
      lines: priorOrders.flatMap((row) => (row.items || []).map((item) => ({ ...sentLine(item), orderId: row.id }))),
      products: catalogueProducts(),
    });
    stageRepeat(plan);
  }

  async function sendRows(rows, doneMessage) {
    if (!session || !rows.length || sending) return;
    setSending(true);
    if (state.developmentDatabase) {
      const payload = rows.map((row) => {
        const courseLabel = `Course: ${row.course || "Mains"}`;
        const seatLabel = Number.isInteger(row.seat) ? `Seat ${row.seat}` : "";
        const note = [seatLabel, String(row.instructions || "").trim()].filter(Boolean).join(". ");
        const instructions = note.includes(courseLabel) ? note : (note ? `${courseLabel}. ${note}` : courseLabel);
        return {
          itemId: row.itemId,
          name: row.name,
          modifierIds: row.modifierIds,
          instructions,
          quantity: row.quantity,
          course: row.course,
          clientKey: row.clientKey,
          preparationId: row.modifierIds.find((id) => ["fried", "scrambled", "poached"].includes(id)) || "",
        };
      });
      const sentIds = new Set(rows.map((row) => row.id));
      rows.forEach((row) => sentKeysRef.current.add(row.clientKey));
      setKeptSent((prev) => [
        ...prev.filter((row) => !rows.some((item) => item.clientKey === row.clientKey)),
        ...rows.map((row) => ({
          id: `pending-${row.clientKey}`,
          clientKey: row.clientKey,
          sessionId: session.id,
          name: row.name,
          quantity: row.quantity,
          price: row.linePrice,
          modifiers: row.modifiers || [],
          instructions: row.instructions,
          course: row.course,
          courseSource: "recorded",
          status: "queued",
          stationName: "Saving",
        })),
      ]);
      setDrafts((prev) => prev.filter((item) => !sentIds.has(item.id)));
      setSending(false);
      report("Sent. The kitchen ticket is saving.");
      const persist = async () => {
        let result = dispatch("sendItems", [session.id, payload], doneMessage);
        if (result && typeof result.then === "function") result = await result;
        if (result?.ok && Number(result.sent) === payload.length) {
          setKeptSent((prev) => prev.map((row) => (
            rows.some((item) => item.clientKey === row.clientKey)
              ? { ...row, status: "sent", stationName: "Sent" }
              : row
          )));
          const pending = Array.isArray(result.unrouted) ? result.unrouted : [];
          report(pending.length
            ? `${doneMessage} Pending routing: ${pending.join(", ")}. The price was saved. A manager can choose a station without adding another charge.`
            : doneMessage);
          return;
        }
        rows.forEach((row) => sentKeysRef.current.delete(row.clientKey));
        setKeptSent((prev) => prev.filter((row) => !rows.some((item) => item.clientKey === row.clientKey)));
        setDrafts((prev) => [...rows.filter((row) => !prev.some((item) => item.clientKey === row.clientKey)), ...prev]);
        report(`Not sent. ${rows.map((row) => row.name).join(" and ")} ${result?.reason ? `(${result.reason}) ` : ""}is back on the ticket.`);
      };
      persist();
      return;
    }
    let failed = null;
    let failedReason = null;
    const unrouted = [];
    for (const row of rows) {
      const courseLabel = `Course: ${row.course || "Mains"}`;
      const seatLabel = Number.isInteger(row.seat) ? `Seat ${row.seat}` : "";
      const note = [seatLabel, String(row.instructions || "").trim()].filter(Boolean).join(". ");
      const instructions = note.includes(courseLabel) ? note : (note ? `${courseLabel}. ${note}` : courseLabel);
      let result = dispatch(
        "addItem",
        [session.id, {
          itemId: row.itemId,
          modifierIds: row.modifierIds,
          instructions,
          quantity: row.quantity,
          course: row.course,
          clientKey: row.clientKey,
          preparationId: row.modifierIds.find((id) => ["fried", "scrambled", "poached"].includes(id)) || "",
        }],
        `${row.name} sent to the kitchen ticket.`,
      );
      if (result && typeof result.then === "function") result = await result;
      if (!result?.ok) {
        failed = row.name;
        failedReason = result?.reason || null;
        break;
      }
      if (result.reason === "station_not_configured") unrouted.push(row.name);
      setDrafts((prev) => prev.filter((item) => item.id !== row.id));
    }
    setSending(false);
    if (failed) {
      report(`${failed} could not be sent${failedReason ? ` (${failedReason})` : ""}. Other unsent items stay on the ticket.`);
      return;
    }
    report(unrouted.length
      ? `${doneMessage} Pending routing: ${unrouted.join(", ")}. The price was saved. A manager can choose a station without adding another charge.`
      : doneMessage);
  }

  function sendToKitchen() {
    return sendRows(sessionDrafts.filter((row) => !row.held), "Unheld items were sent. Held courses stay on the ticket.");
  }

  function moveDraft(row, nextCourse) {
    if (!nextCourse || nextCourse === row.course) return;
    const next = { ...row, course: nextCourse };
    setDrafts((prev) => prev.map((item) => (item.id === row.id ? next : item)));
    if (state.developmentDatabase) {
      dispatch("saveDraft", {
        id: next.id,
        sessionId: next.sessionId,
        clientKey: next.clientKey,
        itemId: next.itemId,
        name: next.name,
        quantity: next.quantity,
        modifierIds: next.modifierIds,
        instructions: next.instructions,
        course: next.course,
        held: next.held,
        unitPrice: next.unitPrice,
      }, `${next.name} moved to ${nextCourse}. It was not sent.`);
    }
  }

  function holdCourse(name) {
    setDrafts((prev) => prev.map((row) => (row.sessionId === session?.id && row.course === name ? { ...row, held: true } : row)));
    if (state.developmentDatabase && session) {
      dispatch("holdDrafts", { sessionId: session.id, course: name }, "Course held. Nothing was sent to the kitchen.");
    }
  }

  function fireCourse(name) {
    return sendRows(
      sessionDrafts.filter((row) => row.course === name),
      `${name} fired. The same send does not create a second charge.`,
    );
  }

  function requestBill() {
    if (!session) return;
    setScreen((prev) => ({ ...prev, billRequests: { ...prev.billRequests, [session.id]: true } }));
    report("Bill requested on this screen. The cashier opens the bill. No bill was created yet.");
  }

  return (
    <div className={`desk desk-waiter${posOpen ? " desk-waiter-pos" : ""}`}>
      <header className="desk-top">
        <div>
          <p className="desk-kicker">Waiter</p>
          <strong>{posOpen ? tableGroupLabel(state, selected.id) : "Floor · pick a table"}</strong>
        </div>
        <p className="desk-screen-note">
          {posOpen
            ? "Categories → product → modifiers → ticket. Send when the round is ready."
            : "Tap a free table, enter covers, and open the order. Reception can still seat a guest."}
        </p>
        {!posOpen && (
          <div className="desk-phone-switch" role="tablist" aria-label="Waiter panes">
            <button type="button" role="tab" aria-selected={phonePane === "floor"} onClick={() => setPhonePane("floor")}>Floor plan</button>
            <button type="button" role="tab" aria-selected={phonePane === "list"} onClick={() => setPhonePane("list")}>Table list</button>
          </div>
        )}
        <div className="desk-tools">
          {posOpen && <button type="button" onClick={leavePos}>Tables</button>}
          {session && <button type="button" onClick={() => onRole("kitchen")}>Continue to kitchen</button>}
          {(ticket?.status === "ready" || ticket?.status === "served") && (
            <button type="button" onClick={() => onRole("cashier")}>Continue to cashier</button>
          )}
        </div>
      </header>

      {!posOpen && (
        <div className="desk-body" data-phone-pane={phonePane}>
          <aside className="desk-list" aria-label="Tables in service">
            <section>
              <button type="button" className="desk-group" aria-expanded="true">
                <span className="desk-caret" aria-hidden="true">▾</span>
                <span>In service</span>
                <span className="desk-count">{occupied.length}</span>
                <span className="desk-covers">{occupied.length ? "On the floor" : "None seated"}</span>
              </button>
              <ul>
                {occupied.map((table) => {
                  const guest = reservationByTable(state, table.id);
                  return (
                    <li key={table.id}>
                      <button
                        type="button"
                        className="desk-row"
                        aria-pressed={selected?.id === table.id}
                        onClick={() => chooseTable(table.label)}
                      >
                        <span className="desk-time">{table.label}</span>
                        <strong>{guest ? guestName(state, guest.guestId) : "Table"}</strong>
                        <span className="desk-party">{guest ? guest.partySize : "—"}</span>
                        <span className={`desk-pill desk-pill-${table.status}`}>{tableStatusLabel(table.status)}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
            <section>
              <button type="button" className="desk-group" aria-expanded="true">
                <span className="desk-caret" aria-hidden="true">▾</span>
                <span>Free tables</span>
                <span className="desk-count">{freeTables.length}</span>
              </button>
              <ul>
                {freeTables.map((table) => (
                  <li key={table.id}>
                    <button
                      type="button"
                      className="desk-row"
                      data-open-table={table.label}
                      onClick={() => {
                        setSelectedId(table.id);
                        setCoverTable(table);
                        setCovers(String(Math.min(2, Number.isInteger(table.maxSeats) && table.maxSeats > 0 ? table.maxSeats : 2)));
                      }}
                    >
                      <span className="desk-time">{table.label}</span>
                      <strong>Open</strong>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </aside>
          <section className="desk-floor" aria-label="Restaurant floor">
            {khobar || state.tables.some((table) => table.active !== false && !table.removed) ? (
              <ServiceFloor
                state={state}
                layout={layout}
                selectedLabel={selectedLabel || selected?.label || null}
                onSelect={chooseTable}
              />
            ) : (
              <p>No tables are in service for this branch.</p>
            )}
          </section>
          {coverTable && (
            <form className="desk-covers-form" role="dialog" aria-label="Covers" onSubmit={openWalkIn}>
              <h2>Table {coverTable.label}</h2>
              <label>
                Covers
                <input
                  aria-label="Covers"
                  inputMode="numeric"
                  min="1"
                  max={Number.isInteger(coverTable.maxSeats) && coverTable.maxSeats > 0 ? coverTable.maxSeats : 12}
                  value={covers}
                  onChange={(event) => setCovers(event.target.value)}
                />
              </label>
              <p>{Number.isInteger(coverTable.maxSeats) && coverTable.maxSeats > 0 ? `This table seats ${coverTable.maxSeats}.` : "Seat count is not verified for this table."}</p>
              <button type="submit" className="svc-primary">Open table</button>
            </form>
          )}
        </div>
      )}

      {posOpen && (
        <div className="pos-body">
          <aside className="pos-ticket" role="region" aria-label="Open order">
            <header className="pos-ticket-head">
              <div>
                <p className="desk-kicker">{tableStatusLabel(selected.status)} · DINE IN</p>
                <h2>{tableGroupLabel(state, selected.id)}</h2>
              </div>
              <button type="button" className="desk-icon" onClick={leavePos} aria-label="Back to tables">×</button>
            </header>

            <dl className="desk-facts">
              <div><dt>Guest</dt><dd>{reservation ? guestName(state, reservation.guestId) : "No guest"}</dd></div>
              <div><dt>Covers</dt><dd>{reservation ? reservation.partySize : "—"}</dd></div>
              <div><dt>Session</dt><dd>{session ? "Open" : "Not open"}</dd></div>
              <div>
                <dt>Kitchen</dt>
                <dd>{ticket ? statusLabel(ticket.status) : "—"}</dd>
              </div>
            </dl>

            <div className="desk-drawer-actions">
              {session ? (
                <p className="desk-quiet pos-session-note">Dining session is open</p>
              ) : (
                <button
                  type="button"
                  className="svc-primary"
                  disabled={!canOpen}
                  onClick={() => dispatch("openSession", selected.id, "Dining session open. One kitchen ticket was created.")}
                >
                  Open dining session
                </button>
              )}
              <button type="button" onClick={() => onRole("host")}>Back to host</button>
            </div>

            <h3>Ticket</h3>
            <div className="pos-course-bar">
              <div className="svc-seg" role="group" aria-label="Serving course">
                {courses.map((name) => (
                  <button key={name} type="button" aria-pressed={course === name} onClick={() => setCourse(name)}>{name}</button>
                ))}
                <button type="button" onClick={() => {
                  const name = window.prompt("Course name");
                  const trimmed = String(name || "").trim();
                  if (!trimmed || courses.includes(trimmed)) return;
                  setCourses((current) => [...current, trimmed]);
                  setCourse(trimmed);
                }}>+</button>
              </div>
              <label className="svc-sr">
                Course
                <select aria-label="Course" value={course} onChange={(event) => setCourse(event.target.value)}>
                  {courses.map((name) => <option key={name} value={name}>{name}</option>)}
                </select>
              </label>
              <label>
                Seat
                <select aria-label="Seat" value={seat} onChange={(event) => setSeat(event.target.value)}>
                  <option value="">Table</option>
                  {Array.from({ length: Number(reservation?.partySize) || 0 }, (_, index) => (
                    <option key={index + 1} value={String(index + 1)}>{index + 1}</option>
                  ))}
                </select>
              </label>
              <button type="button" onClick={() => holdCourse(course)}>Hold {course}</button>
              <button type="button" onClick={() => fireCourse(course)}>Fire {course}</button>
            </div>
            {!sessionDrafts.length && sentItems.length === 0 && (
              <p>No items yet. Choose a category, then a dish.</p>
            )}

            <ul className="pos-lines">
              {courseGroups(courses, sessionDrafts, sentItems).map((group) => (
                <li key={group.name || "sent"} className="pos-course-group">
                  {group.name ? <div className="pos-course">
                    <strong>{group.name}{group.held ? " — Held" : ""}</strong>
                    <span>
                      {group.drafts.length ? (
                        <>
                          <button type="button" onClick={() => holdCourse(group.name)}>Hold</button>
                          <button type="button" onClick={() => fireCourse(group.name)}>Fire</button>
                        </>
                      ) : null}
                    </span>
                  </div> : null}
                  <ul>
                    {group.drafts.map((row) => (
                      <li key={row.id} className="is-draft">
                        <div className="pos-line-main">
                          <strong>{row.quantity} × {row.name}</strong>
                          <span>{money(row.linePrice)}</span>
                        </div>
                        {row.modifiers.length > 0 && (
                          <span className="pos-line-meta">{pricedModifierText(row.modifiers)}</span>
                        )}
                        {row.instructions ? <span className="pos-line-meta">{row.instructions}</span> : null}
                        {Number.isInteger(row.seat) ? <span className="pos-line-meta">Seat {row.seat}</span> : null}
                        <span className="pos-line-status">{row.held ? "Held" : "Unsent"}</span>
                        <label>
                          Move course
                          <select aria-label={`Move ${row.name}`} value={row.course} onChange={(event) => moveDraft(row, event.target.value)}>
                            {courses.map((name) => <option key={name} value={name}>{name}</option>)}
                          </select>
                        </label>
                        <button type="button" className="pos-line-remove" onClick={() => removeDraft(row.id)}>Remove</button>
                      </li>
                    ))}
                    {group.sent.map((item) => (
                      <li key={item.id}>
                        <div className="pos-line-main">
                          <strong>{item.quantity || 1} × {item.name}</strong>
                          <span>{money(item.price)}</span>
                        </div>
                        {item.modifiers?.length > 0 && (
                          <span className="pos-line-meta">{pricedModifierText(item.modifiers)}</span>
                        )}
                        {item.instructions ? <span className="pos-line-meta">{item.instructions}</span> : null}
                        <span className="pos-line-status">{[guestStatus(item.status), item.stationName || (item.station === "bar" ? "Bar" : item.station === "kitchen" ? "Kitchen" : ""), item.course].filter(Boolean).join(" · ")}</span>
                        <button type="button" disabled={item.status === "cancelled"} onClick={() => repeatSent(item)}>Repeat</button>
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>

            <div className="pos-ticket-foot">
              <p className="pos-total">
                {running == null
                  ? "No bill from this phone."
                  : `Order so far ${money(running)}. No bill from this phone.`}
              </p>
              <div className="desk-drawer-actions">
                <button
                  type="button"
                  className="svc-primary"
                  disabled={!sessionDrafts.length || sending || !session}
                  onClick={sendToKitchen}
                >
                  {sending ? "Sending…" : "Send now"}
                </button>
                <button type="button" disabled={!sessionDrafts.length || sending} onClick={() => sendRows(sessionDrafts, "Remaining items were sent.")}>
                  Send remaining
                </button>
                <button type="button" disabled={!session || !(order?.items || []).length} onClick={repeatCheck}>Repeat check</button>
                <button type="button" disabled={!session} onClick={repeatEarlierVisit}>Previous visit</button>
                <button type="button" disabled>
                  Print
                </button>
                <button
                  type="button"
                  disabled={ticket?.status !== "ready"}
                  onClick={() => dispatch("markServed", order.id, "Items marked served.")}
                >
                  Mark served
                </button>
                <button type="button" disabled={!order?.items?.length && !sessionDrafts.length} onClick={requestBill}>
                  Request bill
                </button>
              </div>
            </div>
          </aside>

          <section className="pos-menu" aria-label="Menu">
            <div className="pos-menu-tools">
              <div className="pos-nav">
                <button
                  type="button"
                  disabled={showCategories}
                  onClick={() => { setShelf("categories"); setCategoryId(""); setQuery(""); }}
                >
                  Back
                </button>
                <button
                  type="button"
                  aria-pressed={!categoryId && shelf === "products"}
                  onClick={() => { setShelf("products"); setCategoryId(""); }}
                >
                  All Products
                </button>
              </div>
              <label className="pos-search">
                Search products
                <input
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    if (event.target.value.trim()) setShelf("products");
                  }}
                  placeholder="Search products"
                />
              </label>
              <label>
                Sort
                <select aria-label="Menu sort" value={sortMode} onChange={(event) => setSortMode(event.target.value)}>
                  <option value="menu">Menu order</option>
                  <option value="az">A–Z</option>
                  <option value="za">Z–A</option>
                </select>
              </label>
              {categoryId && (
                <label>
                  Section
                  <select aria-label="Menu section" value={sectionName} onChange={(event) => setSectionName(event.target.value)}>
                    <option value="">All sections</option>
                    {sectionGroups((menu.lines || []).filter((line) => String(line.categoryId || line.categoryName || "menu") === categoryId)).map((group) => (
                      <option key={group.name} value={group.name}>{group.name}</option>
                    ))}
                  </select>
                </label>
              )}
            </div>
            <CatalogueNotes menu={menu} />

            {showCategories ? (
              <ul className="pos-grid pos-cats-grid">
                {categories.map((row) => (
                  <li key={row.id}>
                    <button
                      type="button"
                      className="pos-tile pos-cat-tile"
                      onClick={() => {
                        setCategoryId(row.id);
                        setShelf("products");
                      }}
                    >
                      <span className="pos-art"><ProductArt image={row.image} name={row.name} /></span>
                      <span className="pos-tile-name">{row.name}</span>
                      <span className="pos-tile-price">{row.count} items</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <>
                {filtered.length === 0 && <p>No orderable products are available.</p>}
                {menuGroups.map((group) => (
                  <div key={group.name || "products"}>
                    {group.name ? <h3 className="pos-section">{group.name}</h3> : null}
                    <ul className="pos-grid">
                      {group.lines.map((line) => (
                        <li key={line.itemId}>
                          <button
                            type="button"
                            className={`pos-tile${!line.orderable ? " is-blocked" : ""}`}
                            disabled={!session}
                            onClick={() => openProduct(line)}
                          >
                            <span className="pos-art"><ProductArt image={line.image} name={line.name} /></span>
                            <span className="pos-tile-name">{line.name}</span>
                            <span className="pos-tile-price">{money(line.price)}</span>
                            {!line.orderable && <span className="pos-tile-warn">Not on service menu</span>}
                          </button>
                          <h3 className="svc-sr">{line.name}</h3>
                          {!line.orderable && (
                            <p className="svc-gap">
                              This catalogue item is not in the simulated service menu, so it cannot be sent.
                            </p>
                          )}
                          {!session && line.orderable && (
                            <p className="svc-gap">Open the dining session before sending.</p>
                          )}
                          <button
                            type="button"
                            className="pos-send"
                            disabled={!session || !line.orderable}
                            onClick={() => openProduct(line)}
                          >
                            {order?.items?.length || sessionDrafts.length ? `Add ${line.name}` : `Send ${line.name}`}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </>
            )}
          </section>
        </div>
      )}

      {config && (
        <div className="pos-shade" role="presentation" onClick={() => setConfig(null)}>
          <div
            className="pos-dialog"
            role="dialog"
            aria-label={`Configure ${config.line.name}`}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="pos-dialog-head">
              <div className="pos-dialog-hero">
                <span className="pos-art pos-art-lg"><ProductArt image={config.line.image} name={config.line.name} /></span>
                <div>
                  <h2>{config.line.name}</h2>
                  <p>{money(configPrice)}</p>
                </div>
              </div>
              <button type="button" className="desk-icon" onClick={() => setConfig(null)} aria-label="Close item options">×</button>
            </header>

            <label className="pos-qty">
              Quantity
              <span className="pos-qty-controls">
                <button type="button" aria-label="Decrease quantity" onClick={() => setConfig((prev) => ({ ...prev, quantity: Math.max(1, prev.quantity - 1) }))}>−</button>
                <input
                  type="number"
                  min="1"
                  max="99"
                  value={config.quantity}
                  onChange={(event) => setConfig((prev) => ({ ...prev, quantity: Math.max(1, Number(event.target.value) || 1) }))}
                />
                <button type="button" aria-label="Increase quantity" onClick={() => setConfig((prev) => ({ ...prev, quantity: Math.min(99, prev.quantity + 1) }))}>+</button>
              </span>
            </label>

            {configGroups.map((group) => (
              <fieldset key={group.id} className={group.required ? "is-required" : undefined}>
                <legend>{group.name}{group.required ? " · required" : ""}</legend>
                <div className="pos-options">
                  {group.options.map((option) => {
                    const checked = config.modifierIds.includes(option.id);
                    return (
                      <label key={option.id} className={`pos-option${checked ? " is-on" : ""}`}>
                        <input
                          type={group.required && group.max === 1 ? "radio" : "checkbox"}
                          name={`group-${group.id}`}
                          checked={checked}
                          onChange={() => toggleConfigModifier(group, option.id)}
                        />
                        <span>{option.name}</span>
                        <span>{option.priceStatus === "unverified" ? "Price pending approval" : option.priceKind === "instruction" ? "No price change" : money(option.price)}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}

            <label>
              Special instructions for {config.line.name}
              <textarea
                value={config.instructions}
                onChange={(event) => setConfig((prev) => ({ ...prev, instructions: event.target.value }))}
                placeholder="Optional note for the kitchen"
              />
            </label>

            {!config.line.orderable && (
              <p className="svc-gap">
                This catalogue item is not in the simulated service menu, so it cannot be sent.
              </p>
            )}

            <button
              type="button"
              className="svc-primary pos-add-ticket"
              disabled={!configReady}
              onClick={addDraft}
            >
              Add to Ticket · {configPrice == null ? "Price pending approval" : money(configPrice)}
            </button>
            {/* Keep named Send control for legacy workflow tests once configured */}
            <button
              type="button"
              className="pos-send-legacy"
              disabled={!configReady}
              onClick={() => {
                addDraft();
              }}
            >
              {order?.items?.length || sessionDrafts.length ? `Add ${config.line.name}` : `Send ${config.line.name}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
