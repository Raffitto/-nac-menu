import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  addAllocation,
  allocationKey,
  canSubmitPayment,
  adjustmentAmount,
  includedVatLabel,
  paidAmountLabel,
  settledCheckFigures,
  keypadDigit,
  minorToAmount,
  PAYMENT_CHANNELS,
  remainingMinor,
  removeAllocation,
  toMinor,
} from "./cashierDesk";
import ServiceFloor from "./ServiceFloor";
import { activeLayout } from "./layoutDocument";
import { hostTables } from "./floorLayout";
import {
  discountExplanation,
  guestName,
  mappedReasonText,
  money,
  paidToward,
  SEPARATE_BILL_MESSAGE,
  tableGroupLabel,
} from "./serviceShared";
import PinPad from "./StaffPinPad";

function billLineMark(item) {
  const station = item.stationName || (item.station === "bar" ? "Bar" : item.station === "kitchen" ? "Kitchen" : "");
  const course = item.course || "";
  let state = "Unready";
  if (item.status === "draft") state = "Unsent";
  else if (item.status === "queued" || item.status === "ordered" || item.status === "accepted") state = "New";
  else if (item.status === "preparing") state = "Preparing";
  else if (item.status === "ready") state = "Ready";
  else if (item.status === "served") state = "Served";
  else if (item.status === "cancelled") state = "Voided";
  return [state, station, course].filter(Boolean).join(" · ");
}
import { managerPinRequired } from "./pinPad";
import { dedupeOrderableLines } from "./posCatalogue";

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

function checkLabel(orderId) {
  const tail = String(orderId || "").replace(/[^a-z0-9]/gi, "").slice(-4).toUpperCase();
  return tail ? `Check ${tail}` : "No order yet";
}

function paidAmount(bill, state) {
  const payment = (state.payments || []).find((row) => row.billId === bill?.id);
  if (Number.isFinite(payment?.amount) && payment.amount > 0) return payment.amount;
  if (Number.isFinite(bill?.total) && bill.total > 0) return bill.total;
  return null;
}

function ToolIcon({ d }) {
  return (
    <svg className="csh-ico" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
      <path d={d} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const TOOLS = {
  print: "M6 9V4h12v5M6 18h12v-5H6zM6 14h12",
  kitchen: "M8 4v6M12 4v6M16 4v6M6 10h12v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z",
  void: "M6 7h12M9 7V5h6v2M8 7l1 13h6l1-13",
  discount: "M5 12l7-7h5v5l-7 7zM16 8h.01",
  notes: "M6 4h9l3 3v13H6zM15 4v4h4",
  tags: "M4 12V6h6l8 8-6 6zM8 8h.01",
  more: "M6 12h.01M12 12h.01M18 12h.01",
};

export default function CashierWorkspace({ restaurant, dispatch, managerAct, screen, setScreen, role, menu = [], reload, layoutDoc }) {
  const state = restaurant.state;
  const layout = layoutDoc ? activeLayout(layoutDoc) : null;
  const floorTables = layout ? hostTables(layout, state) : null;
  const [view, setView] = useState("floor");
  const [selectedId, setSelectedId] = useState(null);
  const [channelId, setChannelId] = useState(null);
  const [custom, setCustom] = useState("");
  const [tip, setTip] = useState("");
  const [showTip, setShowTip] = useState(false);
  const [payMode, setPayMode] = useState("balance");
  const [tipChannel, setTipChannel] = useState(null);
  const [category, setCategory] = useState("All");
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [managerGate, setManagerGate] = useState(null);
  const [managerShake, setManagerShake] = useState(false);
  const [managerMessage, setManagerMessage] = useState("");
  const [moreOpen, setMoreOpen] = useState(false);
  const [adjust, setAdjust] = useState(null);
  const [allocations, setAllocations] = useState([]);
  const payLock = useRef(false);
  const openSessions = state.sessions.filter((row) => row.status === "open");
  const selected = (state.sessions || []).find((row) => row.id === selectedId) || null;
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
  const catalogue = menuLines(menu);
  const categories = useMemo(() => {
    const names = [...new Set(catalogue.map((row) => row.categoryName || "Menu"))];
    return ["All", ...names];
  }, [catalogue]);
  const products = dedupeOrderableLines(catalogue.filter((row) => {
    const name = `${row.name || ""} ${row.categoryName || ""}`.toLowerCase();
    if (category !== "All" && (row.categoryName || "Menu") !== category) return false;
    return !query || name.includes(query.toLowerCase());
  })).slice(0, 24);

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

  function openPay(mode) {
    setPayMode(mode);
    setTipChannel(null);
    setChannelId(null);
    setView("pay");
    setNotice("");
  }

  function chooseMethod(channel) {
    if (!Number.isFinite(dueMajor)) {
      setNotice("The amount is unavailable. Nothing was added.");
      return;
    }
    if (payMode === "part") {
      setChannelId(channel.id);
      setCustom("");
      return;
    }
    const result = addAllocation(allocations, { channel, dueMinor, tipMinor: 0 });
    if (!result.rejected) remember(result.allocations);
    setNotice(result.rejected ? "That amount was not added." : "");
    setTipChannel(channel);
  }

  function acceptTip(tipMinor) {
    if (!tipChannel) return;
    const tip = Number(tipMinor) > 0 ? Number(tipMinor) : 0;
    setAllocations((current) => {
      let index = -1;
      current.forEach((row, position) => {
        if (row.channelId === tipChannel.id) index = position;
      });
      if (index < 0) return addAllocation(current, { channel: tipChannel, dueMinor, tipMinor: tip }).allocations;
      return current.map((row, position) => (position === index ? { ...row, tipMinor: tip } : row));
    });
    setNotice("");
    setTipChannel(null);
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

  function askManager(action, payload, success) {
    if (!managerPinRequired(role, action)) return run(action, payload, success);
    setManagerMessage("");
    setManagerGate({ action, payload, success });
    return Promise.resolve({ ok: false, reason: "manager_pin_required" });
  }

  async function completeManager(pin) {
    if (!managerGate) return;
    const deviceSecret = typeof localStorage !== "undefined" ? localStorage.getItem("nac-pin-device") || "" : "";
    const result = await run(managerGate.action, { ...managerGate.payload, managerPin: pin, deviceSecret }, managerGate.success);
    if (!result?.ok) {
      setManagerShake(true);
      setManagerMessage(mappedReasonText(result?.reason, "A manager PIN is required for this."));
      window.setTimeout(() => setManagerShake(false), 450);
      return;
    }
    setManagerGate(null);
  }

  async function sendProduct(item) {
    if (!selected) return;
    const result = await run("addItem", [selected.id, {
      itemId: item.itemId || item.id,
      name: item.name,
      price: item.price,
      quantity: 1,
      modifierIds: [],
      clientKey: `csh-${item.itemId || item.id}-${Date.now()}`,
    }], "Item sent. TEST MODE.");
    if (!result?.ok) return;
    const bills = result.state?.bills || result.patch?.bills || state.bills || [];
    const open = bills.some((row) => row.sessionId === selected.id && !row.finalizedAt && Number.isFinite(row.total));
    if (!open) {
      await run("openBill", selected.id, "Bill opened in the local development database. No payment was captured.");
    }
  }

  async function openBillView(session) {
    setSelectedId(session.id);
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
    const payload = {
      billId: bill.id,
      sessionId: selected.id,
      allocations: allocations.map((row) => ({
        amount: minorToAmount(row.amountMinor),
        tender: row.tender,
        idempotencyKey: allocationKey(bill.id, row),
      })),
    };
    try {
      let result;
      if (state.developmentDatabase) {
        result = await run("settleSimulatedCheck", payload, "Table updated. The payment was simulated.");
      } else {
        result = { ok: true };
        for (const row of payload.allocations) {
          result = await run("pay", [selected.id, {
            amount: row.amount,
            tender: row.tender,
            clientPaymentId: row.idempotencyKey,
          }], "Table updated. The payment was simulated.");
          if (!result?.ok) break;
        }
        if (result?.ok) {
          result = await run("closeTable", selected.id, "Table updated. The payment was simulated.");
        }
      }
      if (!result?.ok) {
        setNotice(`Not confirmed. ${result?.reason || "The payment was not recorded."} No payment was captured.`);
        return;
      }
      writeDraft(bill.id, []);
      setAllocations([]);
      setView("floor");
      setSelectedId(null);
      setNotice("Table updated. The payment was simulated.");
      if (reload) reload();
    } finally {
      payLock.current = false;
      setSubmitting(false);
    }
  }

  const settled = settledCheckFigures(bill);
  const shownTotal = settled?.total != null ? settled.total : (Number.isFinite(dueMajor) ? dueMajor : (Number.isFinite(bill?.total) ? bill.total : null));
  const totalLabel = paidAmountLabel(shownTotal);
  const ticket = (
    <aside className="csh-ticket" aria-label="Bill ticket">
      <header className="csh-ticket-head">
        <p className="csh-kicker">DINE IN (Table {selected ? tableGroupLabel(state, selected.tableId).replace(/^Table\s*/i, "") : "—"})</p>
        <p className="csh-guest">{selected ? guestName(state, selected.guestId) : ""}</p>
        <p className="csh-ref">{order ? checkLabel(order.id) : "No order yet"}</p>
      </header>
      <ul className="csh-lines">
        {(order?.items || []).map((item) => (
          <li key={item.id}>
            <span>{item.quantity || 1} × {item.name}</span>
            <span>{billLineMark(item)}</span>
            <span>{item.status === "cancelled" ? "Voided" : money(item.price)}</span>
            {item.status !== "cancelled" && bill && !bill.finalizedAt && (
              <button type="button" onClick={() => askManager("voidItem", {
                billId: bill.id,
                itemId: item.id,
                reason: "Voided before payment",
                idempotencyKey: `void:${item.id}`,
              }, "Voided. The line is off the check. No payment was captured.")}>Void</button>
            )}
          </li>
        ))}
        {(state.orderDrafts || []).filter((row) => row.sessionId === selected?.id).map((row) => (
          <li key={row.id}>
            <span>{row.quantity || 1} × {row.name}</span>
            <span>Unsent{row.course ? ` · ${row.course}` : ""}</span>
            <span>{money(row.linePrice)}</span>
          </li>
        ))}
      </ul>
      <footer className="csh-ticket-foot">
        {bill?.amountProvenance === "reconstructed" && bill.amountLimitation && <p>{bill.amountLimitation}</p>}
        {settled ? (
          <>
            {paidAmountLabel(settled.subtotal) ? <p>Subtotal {paidAmountLabel(settled.subtotal)}</p> : null}
            <p>{settled.vat == null ? "VAT not recorded" : `incl. VAT 15%: ${settled.vat.toFixed(2)} SAR`}</p>
            {totalLabel ? <p className="csh-total-label">TOTAL {totalLabel}</p> : null}
          </>
        ) : (
          <>
            {totalLabel ? <p className="csh-total-label">TOTAL {totalLabel}</p> : null}
            {includedVatLabel(Number.isFinite(dueMajor) ? dueMajor : bill?.total)
              ? <p>{includedVatLabel(Number.isFinite(dueMajor) ? dueMajor : bill?.total)}</p>
              : null}
          </>
        )}
        {view === "bill" && !bill?.finalizedAt && (
          <button type="button" className="csh-total" onClick={() => openPay("balance")}>PAY</button>
        )}
      </footer>
    </aside>
  );

  const paidChecks = (state.bills || [])
    .filter((row) => row.finalizedAt || row.status === "paid")
    .slice()
    .sort((a, b) => String(b.finalizedAt).localeCompare(String(a.finalizedAt)))
    .slice(0, 30);
  const paidSession = (sessionId) => (state.sessions || []).find((row) => row.id === sessionId);
  const paidTable = (session) => session && (state.tables || []).find((row) => row.id === session.tableId);

  function openAdjust(kind) {
    if (!bill) return;
    if (kind === "discount" && (bill.finalizedAt || bill.status === "paid")) return;
    setAdjust({ kind, basis: "amount", value: "" });
    setMoreOpen(false);
  }

  function submitAdjust(event) {
    event.preventDefault();
    if (!bill || !adjust) return;
    const value = adjustmentAmount(adjust.value);
    if (value == null) {
      setNotice("Enter an amount first.");
      return;
    }
    if (adjust.kind === "discount" && adjust.basis === "percent" && value > 100) {
      setNotice("A percent discount cannot be more than 100.");
      return;
    }
    if (adjust.kind === "refund") {
      const full = paidAmount(bill, state);
      if (full != null && value > full) {
        setNotice("That refund is more than the paid total.");
        return;
      }
      const payment = (state.payments || []).find((row) => row.billId === bill.id);
      askManager("recordRefund", {
        billId: bill.id,
        sessionId: selected?.id,
        paymentId: payment?.id || null,
        amount: value,
        tender: payment?.tender || "card",
        reason: "Simulated refund",
        idempotencyKey: payment?.id ? `refund:${payment.id}:${value}` : `refund:${bill.id}:${value}`,
      }, `${value.toFixed(2)} SAR refund recorded. No card was refunded.`);
    } else {
      askManager("discountBill", {
        billId: bill.id,
        basis: adjust.basis === "percent" ? "percent" : "amount",
        value,
        reason: adjust.basis === "percent" ? "Percent manager discount" : "Manager discount",
        idempotencyKey: `discount:${bill.id}:${adjust.basis}:${value}`,
      }, adjust.basis === "percent"
        ? `${value}% recorded. The bill stays unpaid.`
        : `${value.toFixed(2)} SAR recorded. The bill stays unpaid.`);
    }
    setAdjust(null);
  }

  return (
    <div className="csh" data-view={view}>
      {view === "orders" && (
        <section className="csh-orders" aria-label="Paid checks">
          <h2>Paid checks</h2>
          {notice && <p role="status">{notice}</p>}
          {paidChecks.length === 0 && <p>No paid checks on this branch yet.</p>}
          <ul>
            {paidChecks.map((row) => {
              const session = paidSession(row.sessionId);
              const table = paidTable(session);
              const total = paidAmountLabel(settledCheckFigures(row)?.total ?? row.total) || "Paid";
              const guest = session ? guestName(state, session.guestId) : "";
              const payments = (state.payments || []).filter((payment) => payment.billId === row.id);
              return (
                <li key={row.id}>
                  <button type="button" onClick={() => { setSelectedId(row.sessionId); setView("bill"); }}>
                    Table {table?.label || "—"} · {total} · Paid
                  </button>
                  {guest ? <p>Visit for {guest} · {total}</p> : null}
                  {payments.map((payment) => {
                    const tender = payment.tender === "cash" ? "Cash" : payment.tender === "card" ? "Card" : payment.tender === "transfer" ? "Transfer" : "Payment";
                    const amount = paidAmountLabel(payment.amount) || "Amount unavailable";
                    return (
                      <p key={payment.id}>
                        {tender} · {amount} · contract method simulated{payment.recordedAt ? "" : " · no timestamp"}
                      </p>
                    );
                  })}
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {view === "floor" && (
        <section className="desk-floor" aria-label="Restaurant floor">
          {notice && <p role="status">{notice}</p>}
          <ServiceFloor
            state={state}
            layout={layout}
            tables={layout ? null : floorTables}
            onSelect={(label) => {
              const table = (state.tables || []).find((row) => String(row.label) === String(label) && row.active !== false && !row.removed);
              const session = table && openSessions.find((row) => row.tableId === table.id || (row.combinedTableIds || []).includes(table.id) || row.id === table.sessionId);
              if (!session) {
                setNotice("This table has no open bill.");
                return;
              }
              openBillView(session);
            }}
          />
        </section>
      )}

      {view !== "floor" && view !== "orders" && selected && (
        <div className="csh-desk">
          {ticket}
          <section className="csh-main">
            {view === "bill" && (
              <>
                <div className="csh-tools" aria-label="Check tools">
                  <button type="button" onClick={() => openPay("part")}>Split</button>
                  <button type="button" disabled={!bill || Boolean(bill.finalizedAt) || bill.status === "paid" || (!discount.permitted && role !== "cashier" && role !== "manager")} onClick={() => openAdjust("discount")}><ToolIcon d={TOOLS.discount} />Discount</button>
                  <button type="button" disabled={!bill} onClick={() => openAdjust("refund")}><ToolIcon d={TOOLS.void} />Refund</button>
                  <button type="button" onClick={printCheck}><ToolIcon d={TOOLS.print} />Print</button>
                  <button type="button" disabled={Boolean(bill?.finalizedAt) || bill?.status === "paid"} onClick={() => openPay("balance")}>Pay</button>
                  <button type="button" aria-expanded={moreOpen} onClick={() => setMoreOpen((open) => !open)}><ToolIcon d={TOOLS.more} />More</button>
                </div>
                {moreOpen && (
                  <div className="csh-tools" role="menu" aria-label="More check actions">
                    <button type="button" disabled={!bill || Boolean(bill.finalizedAt)} onClick={() => {
                      if (!bill || bill.finalizedAt) return;
                      const line = (order?.items || []).find((item) => item.status !== "cancelled");
                      if (!line) {
                        setNotice("There is no open line to void.");
                        return;
                      }
                      askManager("voidItem", {
                        billId: bill.id,
                        itemId: line.id,
                        reason: "Voided before payment",
                        idempotencyKey: `void:${line.id}`,
                      }, "Voided. The line is off the check. No payment was captured.");
                      setMoreOpen(false);
                    }}>Void an open line</button>
                    <button type="button" disabled={!bill} onClick={() => openAdjust("refund")}>Refund</button>
                  </div>
                )}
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
                    <button key={item.itemId || item.id} type="button" aria-label={item.name} onClick={() => sendProduct(item)}>
                      <span className="csh-dish">{item.name}</span>
                      <span className="csh-price">{money(item.price)}</span>
                    </button>
                  ))}
                </div>
                {notice && <p className="csh-note" role="status">{notice}</p>}
                {adjust && (
                  <form className="csh-sheet-card" aria-label={adjust.kind === "refund" ? "Refund amount" : "Discount amount"} onSubmit={submitAdjust}>
                    <h3>{adjust.kind === "refund" ? "Refund" : "Discount"}</h3>
                    {adjust.kind === "discount" && (
                      <div>
                        <button type="button" aria-pressed={adjust.basis === "amount"} onClick={() => setAdjust((current) => ({ ...current, basis: "amount" }))}>SAR</button>
                        <button type="button" aria-pressed={adjust.basis === "percent"} onClick={() => setAdjust((current) => ({ ...current, basis: "percent" }))}>%</button>
                      </div>
                    )}
                    <label>
                      Amount
                      <input
                        aria-label={adjust.kind === "refund" ? "Refund amount" : "Discount amount"}
                        inputMode="decimal"
                        value={adjust.value}
                        onChange={(event) => setAdjust((current) => ({ ...current, value: event.target.value }))}
                      />
                    </label>
                    {adjust.kind === "refund" && (
                      <button type="button" onClick={() => setAdjust((current) => ({ ...current, value: paidAmount(bill, state) == null ? "" : String(paidAmount(bill, state)) }))}>Full</button>
                    )}
                    <button type="submit" className="svc-primary">Continue</button>
                    <button type="button" onClick={() => setAdjust(null)}>Cancel</button>
                  </form>
                )}
              </>
            )}
            {view === "pay" && (
              <>
                <h2>PAYMENT METHODS</h2>
                <p className="csh-note">Simulated. Pay does not take a card or cash payment.</p>
                <div className="csh-channels" aria-label="Payment methods">
                  {PAYMENT_CHANNELS.map((channel) => (
                    <button key={channel.id} type="button" onClick={() => chooseMethod(channel)}>
                      {channel.label}
                    </button>
                  ))}
                </div>
                {payMode === "part" && channelId && Number.isFinite(dueMajor) && (
                  <div className="csh-sheet" role="presentation">
                  <div className="csh-sheet-card" role="dialog" aria-label="Amount">
                    <button type="button" onClick={() => chooseFull(PAYMENT_CHANNELS.find((row) => row.id === channelId))}>
                      {minorToAmount(remaining)} SAR
                    </button>
                    <div className="csh-keypad" role="group" aria-label="Amount keypad">
                      {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "C"].map((key) => (
                        <button key={key} type="button" onClick={() => setCustom((current) => keypadDigit(current, key))}>{key === "C" ? "Clear" : key}</button>
                      ))}
                    </div>
                    <p>Custom amount {custom || "0"} SAR</p>
                    <button type="button" onClick={() => chooseCustom(PAYMENT_CHANNELS.find((row) => row.id === channelId))}>Add amount</button>
                    <button type="button" onClick={() => setChannelId(null)}>Cancel</button>
                  </div>
                  </div>
                )}
                {tipChannel && (
                  <div className="csh-sheet" role="presentation">
                    <div className="csh-sheet-card" role="dialog" aria-label="Tip Suggestions">
                      <h3>Tip Suggestions</h3>
                      <button type="button" onClick={() => acceptTip(Math.round(remaining * 0.1))}>10%</button>
                      <button type="button" onClick={() => acceptTip(Math.round(remaining * 0.15))}>15%</button>
                      <button type="button" onClick={() => setShowTip(true)}>Custom</button>
                      {showTip && <input aria-label="Custom tip" inputMode="decimal" value={tip} onChange={(event) => setTip(event.target.value)} />}
                      {showTip && <button type="button" onClick={() => acceptTip(toMinor(tip) || 0)}>Add tip</button>}
                      <button type="button" onClick={() => acceptTip(0)}>No Tip</button>
                    </div>
                  </div>
                )}
                <h3>TO PAY</h3>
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
                <p>Remaining {Number.isFinite(dueMajor) ? `${minorToAmount(remaining)} SAR` : "unavailable"}</p>
                {notice && <p role="status">{notice}</p>}
                <button type="button" className="csh-total" disabled={!canSubmitPayment(dueMinor, allocations, submitting)} onClick={submitPayment}>
                  {submitting ? "Paying" : "PAY"}
                </button>
              </>
            )}
          </section>
        </div>
      )}
      <nav className="csh-bottom" aria-label="Register">
        <button type="button" aria-current={view === "bill" ? "page" : undefined} onClick={() => setView(selected ? "bill" : "floor")}>Home</button>
        <button type="button" aria-current={view === "orders" ? "page" : undefined} onClick={() => setView("orders")}>Orders</button>
        <button type="button" aria-current={view === "floor" ? "page" : undefined} onClick={() => setView("floor")}>Tables</button>
        <button type="button" onClick={() => setView("floor")}>+ New</button>
      </nav>
      {managerGate && (
        <div className="nac-pin-overlay">
          <PinPad
            title="Manager PIN"
            confirmLabel="Confirm"
            onComplete={completeManager}
            onCancel={() => setManagerGate(null)}
            message={managerMessage}
            shake={managerShake}
          />
        </div>
      )}
      <pre id="csh-receipt" className="csh-receipt">
        {`NAC\nDevelopment/test receipt. No payment was captured.\n${selected ? tableGroupLabel(state, selected.tableId) : ""}\n${order ? order.id : ""}\n${(order?.items || []).map((item) => `${item.quantity || 1} ${item.name} ${money(item.price)}`).join("\n")}\nTotal ${money(Number.isFinite(bill?.total) ? bill.total : dueMajor)}\n${allocations.map((row) => `${row.label} ${minorToAmount(row.amountMinor)} SAR`).join("\n")}`}
      </pre>
    </div>
  );
}
