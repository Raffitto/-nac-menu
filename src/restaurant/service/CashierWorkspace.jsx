import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  addAllocation,
  allocationKey,
  CASHIER_SECTIONS,
  canSubmitPayment,
  keypadDigit,
  minorToAmount,
  paymentAlreadyRecorded,
  PAYMENT_CHANNELS,
  remainingMinor,
  removeAllocation,
  sectionForTable,
  toMinor,
} from "./cashierDesk";
import {
  discountExplanation,
  guestName,
  money,
  paidToward,
  SEPARATE_BILL_MESSAGE,
  tableGroupLabel,
} from "./serviceShared";

const STORAGE = "nac-cashier-allocations";

function readDraft(billId) {
  if (!billId || typeof sessionStorage === "undefined") return [];
  try {
    const parsed = JSON.parse(sessionStorage.getItem(`${STORAGE}:${billId}`) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeDraft(billId, rows) {
  if (!billId || typeof sessionStorage === "undefined") return;
  if (!rows.length) sessionStorage.removeItem(`${STORAGE}:${billId}`);
  else sessionStorage.setItem(`${STORAGE}:${billId}`, JSON.stringify(rows));
}

function menuLines(menu) {
  if (Array.isArray(menu)) return menu;
  if (Array.isArray(menu?.lines)) return menu.lines;
  return [];
}

export default function CashierWorkspace({ restaurant, dispatch, managerAct, screen, setScreen, role, menu = [], reload }) {
  const state = restaurant.state;
  const [sectionId, setSectionId] = useState(() => (
    (restaurant.state.tables || []).some((row) => sectionForTable(row) === "outdoor") ? "outdoor" : "indoor"
  ));
  const [view, setView] = useState("floor");
  const [selectedId, setSelectedId] = useState(null);
  const [menuTableId, setMenuTableId] = useState(null);
  const [channelId, setChannelId] = useState(null);
  const [custom, setCustom] = useState("");
  const [tip, setTip] = useState("");
  const [showTip, setShowTip] = useState(false);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [allocations, setAllocations] = useState([]);
  const payLock = useRef(false);
  const openSessions = state.sessions.filter((row) => row.status === "open");
  const selected = openSessions.find((row) => row.id === selectedId) || null;
  const order = selected ? state.orders.find((row) => row.sessionId === selected.id) : null;
  const sessionBills = selected ? state.bills.filter((row) => row.sessionId === selected.id) : [];
  const rounds = sessionBills.filter((row) => !row.partId || String(row.partId).startsWith("round:"));
  const bill = rounds.find((row) => !row.finalizedAt) || rounds[rounds.length - 1] || null;
  const paid = bill ? paidToward(state.payments, bill.id) : 0;
  const totalKnown = Number.isFinite(bill?.total);
  const dueMajor = state.developmentDatabase && Number.isFinite(bill?.outstanding)
    ? bill.outstanding
    : (totalKnown ? Math.max(0, bill.total - paid) : null);
  const dueMinor = Number.isFinite(dueMajor) ? Math.round(dueMajor * 100) : 0;
  const remaining = remainingMinor(dueMinor, allocations);
  const discount = discountExplanation(role);
  const tables = (state.tables || []).filter((row) => row.active !== false && !row.removed && sectionForTable(row) === sectionId);
  const catalogue = menuLines(menu);
  const categories = useMemo(() => {
    const names = [...new Set(catalogue.map((row) => row.categoryName || "Menu"))];
    return ["All", ...names];
  }, [catalogue]);
  const products = catalogue.filter((row) => {
    const name = `${row.name || ""} ${row.categoryName || ""}`.toLowerCase();
    if (category !== "All" && (row.categoryName || "Menu") !== category) return false;
    return !query || name.includes(query.toLowerCase());
  }).slice(0, 24);

  useEffect(() => {
    setAllocations(bill ? readDraft(bill.id) : []);
    setChannelId(null);
    setCustom("");
  }, [bill?.id]);

  useEffect(() => {
    if (bill) writeDraft(bill.id, allocations);
  }, [bill?.id, allocations]);

  function remember(next) {
    setAllocations(next);
  }

  function chooseFull(channel) {
    const started = performance.now();
    const result = addAllocation(allocations, { channel, dueMinor });
    remember(result.allocations);
    setNotice(result.rejected ? "That amount was not added." : "");
    setChannelId(null);
    return performance.now() - started;
  }

  function chooseCustom(channel) {
    const amountMinor = toMinor(custom);
    const result = addAllocation(allocations, {
      channel,
      dueMinor,
      amountMinor,
      tipMinor: showTip ? toMinor(tip) || 0 : 0,
    });
    if (result.rejected === "over_remaining") {
      setNotice("That channel cannot take more than the remaining amount.");
      return;
    }
    if (result.rejected) {
      setNotice("Enter an amount, then add it.");
      return;
    }
    remember(result.allocations);
    setNotice(result.changeMinor > 0 ? `Change due ${minorToAmount(result.changeMinor)} SAR. The recorded cash is the remaining amount. No payment was captured yet.` : "");
    setCustom("");
    setChannelId(null);
  }

  async function run(action, payload, success) {
    return Promise.resolve(dispatch(action, payload, success));
  }

  async function openBillView(session) {
    setSelectedId(session.id);
    setMenuTableId(null);
    setView("bill");
    const existing = state.bills.find((row) => row.sessionId === session.id && !row.finalizedAt);
    if (!existing && orderFor(session)?.items?.length) {
      await run("openBill", session.id, "Bill opened in the local development database. No payment was captured.");
    }
  }

  function orderFor(session) {
    return state.orders.find((row) => row.sessionId === session.id);
  }

  function printCheck() {
    const node = document.getElementById("csh-receipt");
    if (!node || typeof window.print !== "function") {
      setNotice("Printer is not connected. Nothing was printed.");
      return;
    }
    window.print();
    setNotice("Test receipt sent to the browser print dialog. No payment was captured.");
  }

  async function submitPayment() {
    if (payLock.current || !canSubmitPayment(dueMinor, allocations, submitting) || !selected || !bill) return;
    payLock.current = true;
    setSubmitting(true);
    setNotice("Waiting for confirmation. The bill is not closed yet.");
    let beforePaid = Math.round(paid * 100);
    try {
      for (const row of allocations) {
        const payload = {
          billId: bill.id,
          sessionId: selected.id,
          amount: minorToAmount(row.amountMinor),
          tender: row.tender,
          idempotencyKey: allocationKey(bill.id, row),
        };
        let result = await run("recordSimulatedPayment", payload, "Simulated payment confirmed. The bill is not closed yet. No card was charged.");
        if (!result?.ok && (result?.reason === "service_unavailable" || result?.reason === "timeout")) {
          const fresh = reload ? await reload() : null;
          const afterPaid = Math.round(paidToward(fresh?.state?.payments || [], bill.id) * 100);
          if (paymentAlreadyRecorded(beforePaid, afterPaid, row.amountMinor)) {
            beforePaid = afterPaid;
            continue;
          }
          result = await run("recordSimulatedPayment", payload, "Simulated payment confirmed on retry. The bill is not closed yet.");
        }
        if (!result?.ok) {
          setNotice(`Not confirmed. ${result?.reason || "The payment was not recorded."} No payment was captured.`);
          return;
        }
        beforePaid += row.amountMinor;
      }
      const finalized = await run("finalizeBill", { billId: bill.id }, "Simulated balance settled. The table is not released yet.");
      if (!finalized?.ok) {
        setNotice(`Not confirmed. ${finalized?.reason || "The bill was not closed."}`);
        return;
      }
      const closed = await run("closeTable", selected.id, "Table closed after simulated settlement. No payment was captured.");
      if (!closed?.ok) {
        setNotice(`Not confirmed. ${closed?.reason || "The table was not released."}`);
        return;
      }
      writeDraft(bill.id, []);
      setAllocations([]);
      setView("floor");
      setSelectedId(null);
      setNotice("Table updated. The payment was simulated.");
    } finally {
      payLock.current = false;
      setSubmitting(false);
    }
  }

  const ticket = (
    <aside className="csh-ticket" aria-label="Bill ticket">
      <p className="csh-kicker">DINE IN · {selected ? tableGroupLabel(state, selected.tableId) : "No table"}</p>
      <p>{order ? `Order ${order.id}` : "No order yet"} · {selected ? guestName(state, selected.guestId) : ""}</p>
      <ul className="csh-lines">
        {(order?.items || []).map((item) => (
          <li key={item.id}>
            <span>{item.quantity || 1} × {item.name}</span>
            <span>{item.status === "cancelled" ? "Voided" : money(item.price)}</span>
          </li>
        ))}
      </ul>
      {Number.isInteger(bill?.vatMinor) && <p>Taxes {money(bill.vatMinor / 100)}</p>}
      {bill?.amountProvenance === "snapshot" && Number.isInteger(bill.totalMinor) && <p>Persisted total {money(bill.totalMinor / 100)}.</p>}
      {bill?.amountProvenance === "reconstructed" && bill.amountLimitation && <p>{bill.amountLimitation}</p>}
      <p className="csh-total-label">TOTAL {money(Number.isFinite(bill?.total) ? bill.total : dueMajor)}</p>
    </aside>
  );

  return (
    <div className="csh" data-view={view}>
      {view === "floor" && (
        <section className="csh-floor" aria-label="Tables">
          <header className="csh-floor-bar">
            <h2>Tables</h2>
            {notice && <p role="status">{notice}</p>}
          </header>
          <div className="csh-tiles">
            {tables.map((table) => {
              const session = openSessions.find((row) => row.tableId === table.id || (row.combinedTableIds || []).includes(table.id));
              const occupied = Boolean(session);
              const owner = screen.tableOwners?.[table.id];
              return (
                <button
                  key={table.id}
                  type="button"
                  className={`csh-tile ${occupied ? "is-occupied" : "is-open"}`}
                  onClick={() => setMenuTableId(occupied ? table.id : null)}
                >
                  <strong>Table {table.label}</strong>
                  <span>{occupied ? guestName(state, session.guestId) : "Open"}</span>
                  <span>{table.seats || table.maxSeats || ""}</span>
                  {owner && <span>{owner}</span>}
                </button>
              );
            })}
          </div>
          {menuTableId && (
            <div className="csh-popover" role="menu">
              <button type="button" onClick={() => openBillView(openSessions.find((row) => row.tableId === menuTableId))}>View Bill</button>
              <button type="button" onClick={printCheck}>Print Check</button>
              <button type="button" onClick={() => {
                const name = window.prompt("Table owner name. This label stays on this screen and is not a payment.");
                if (!name) return;
                setScreen((prev) => ({ ...prev, tableOwners: { ...(prev.tableOwners || {}), [menuTableId]: name } }));
                setMenuTableId(null);
              }}>Change Table Owner</button>
            </div>
          )}
          <nav className="csh-sections" aria-label="Floor sections">
            {CASHIER_SECTIONS.map((section) => (
              <button key={section.id} type="button" aria-pressed={sectionId === section.id} onClick={() => { setSectionId(section.id); setMenuTableId(null); }}>
                {section.label}
              </button>
            ))}
          </nav>
        </section>
      )}

      {view !== "floor" && selected && (
        <div className="csh-desk">
          {ticket}
          <section className="csh-main">
            {view === "bill" && (
              <>
                <div className="csh-tools">
                  <button type="button" onClick={printCheck}>Print</button>
                  <button type="button" onClick={() => setNotice("Kitchen display is unchanged. No new ticket was sent.")}>Kitchen</button>
                  <button type="button" disabled={role !== "manager"} onClick={() => {
                    const line = order?.items?.find((item) => item.status !== "cancelled");
                    if (!line || !bill) return;
                    run("voidItem", { billId: bill.id, itemId: line.id, reason: "Manager void", idempotencyKey: `void:${line.id}` }, "Item voided. The line stays in the history and the bill stays unpaid.");
                  }}>Void</button>
                  <button type="button" disabled={!discount.permitted && role !== "cashier"} onClick={() => {
                    if (!bill) return;
                    if (role === "manager") {
                      run("discountBill", { billId: bill.id, basis: "amount", value: 5, reason: "Fixed manager discount", idempotencyKey: `fixed-5:${bill.id}` }, "Five SAR recorded. The bill stays unpaid.");
                    } else {
                      run("requestDiscount", { billId: bill.id, amount: 5, reason: "Guest courtesy", idempotencyKey: `request-5:${bill.id}` }, "Discount requested. A manager must approve it.");
                    }
                  }}>Discount</button>
                  <button type="button" onClick={() => {
                    const line = order?.items?.[0];
                    const note = window.prompt("Note for this check. It is not a charge.");
                    if (!line || !note) return;
                    setScreen((prev) => ({ ...prev, notes: { ...prev.notes, [line.id]: note } }));
                  }}>Notes</button>
                  <button type="button" onClick={() => setNotice("Tag saved on this screen. It is not a charge.")}>Tags</button>
                  <button type="button" onClick={() => setNotice(state.developmentDatabase ? "Separate checks stay unpaid until simulated payments are recorded. No payment gateway is used." : SEPARATE_BILL_MESSAGE)}>More</button>
                </div>
                <label className="csh-search">Search products
                  <input value={query} onChange={(event) => setQuery(event.target.value)} />
                </label>
                <div className="csh-cats">
                  {categories.map((name) => (
                    <button key={name} type="button" aria-pressed={category === name} onClick={() => setCategory(name)}>{name}</button>
                  ))}
                </div>
                <div className="csh-products">
                  {products.map((item) => (
                    <button key={item.itemId || item.id} type="button" onClick={() => selected && run("addItem", [selected.id, { itemId: item.itemId || item.id, quantity: 1, modifierIds: [], clientKey: `csh-${item.itemId || item.id}-${Date.now()}` }], "Item sent. TEST MODE.")}>
                      {item.name}
                    </button>
                  ))}
                </div>
                {notice && <p role="status">{notice}</p>}
                <button type="button" className="csh-total" onClick={() => { setView("pay"); setNotice(""); }}>
                  TOTAL {money(Number.isFinite(dueMajor) ? dueMajor : bill?.total)}
                </button>
              </>
            )}
            {view === "pay" && (
              <>
                <button type="button" onClick={() => setView("bill")}>Back</button>
                <h2>Payment methods</h2>
                <p>TEST MODE. No payment is captured until Pay is confirmed.</p>
                <div className="csh-channels">
                  {PAYMENT_CHANNELS.map((channel) => (
                    <button key={channel.id} type="button" onClick={() => { setChannelId(channel.id); setCustom(""); }}>
                      {channel.label}
                    </button>
                  ))}
                </div>
                {channelId && (
                  <div className="csh-popover" role="dialog" aria-label="Amount">
                    <button type="button" onClick={() => chooseFull(PAYMENT_CHANNELS.find((row) => row.id === channelId))}>
                      {minorToAmount(remaining)} SAR
                    </button>
                    <button type="button" onClick={() => setCustom(custom || "")}>Custom</button>
                    <div className="csh-keypad" role="group" aria-label="Amount keypad">
                      {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "C"].map((key) => (
                        <button key={key} type="button" onClick={() => setCustom((current) => keypadDigit(current, key))}>{key === "C" ? "Clear" : key}</button>
                      ))}
                    </div>
                    <p>Custom amount {custom || "0"} SAR</p>
                    <button type="button" onClick={() => setShowTip((value) => !value)}>{showTip ? "Hide custom tip" : "No tip"}</button>
                    {showTip && <input aria-label="Custom tip" inputMode="decimal" value={tip} onChange={(event) => setTip(event.target.value)} />}
                    <button type="button" onClick={() => chooseCustom(PAYMENT_CHANNELS.find((row) => row.id === channelId))}>Add amount</button>
                    <button type="button" onClick={() => setChannelId(null)}>Cancel</button>
                  </div>
                )}
                <h3>To pay</h3>
                <ul className="csh-lines">
                  {allocations.map((row) => (
                    <li key={row.id}>
                      <span>{row.label}</span>
                      <span>{minorToAmount(row.amountMinor)} SAR</span>
                      {row.changeMinor > 0 && <span>Change {minorToAmount(row.changeMinor)} SAR</span>}
                      {row.tipMinor > 0 && <span>Tip {minorToAmount(row.tipMinor)} SAR is not captured</span>}
                      <button type="button" onClick={() => remember(removeAllocation(allocations, row.id))}>Remove</button>
                    </li>
                  ))}
                </ul>
                <p>Remaining {minorToAmount(remaining)} SAR</p>
                {notice && <p role="status">{notice}</p>}
                <button type="button" className="csh-total" disabled={!canSubmitPayment(dueMinor, allocations, submitting)} onClick={submitPayment}>
                  {submitting ? "Confirming" : "Pay"}
                </button>
              </>
            )}
          </section>
        </div>
      )}
      <pre id="csh-receipt" className="csh-receipt">
        {`NAC\nDevelopment/test receipt. No payment was captured.\n${selected ? tableGroupLabel(state, selected.tableId) : ""}\n${order ? order.id : ""}\n${(order?.items || []).map((item) => `${item.quantity || 1} ${item.name} ${money(item.price)}`).join("\n")}\nTotal ${money(Number.isFinite(bill?.total) ? bill.total : dueMajor)}\n${allocations.map((row) => `${row.label} ${minorToAmount(row.amountMinor)} SAR`).join("\n")}`}
      </pre>
    </div>
  );
}
