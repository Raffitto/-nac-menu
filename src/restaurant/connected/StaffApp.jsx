import React, { useEffect, useState } from "react";
import { restaurantApiBase } from "../devApi/endpoint";
import { LOCAL_DEMO_STAFF } from "../localDemoAccess";
import { DUTY_LABELS, canChangeTask } from "./routing";
import { WEB_PUSH_STATUS } from "./webPush";
import LiveCommand from "./LiveCommand";
import RestaurantSettings from "./RestaurantSettings";
import ServiceIntelligence from "./ServiceIntelligence";
import "./staff.css";

const TOKEN_KEY = "nac-staff-session";

function readSession() {
  try {
    return JSON.parse(window.sessionStorage.getItem(TOKEN_KEY) || "null");
  } catch {
    return null;
  }
}

async function post(path, body, token) {
  try {
    const response = await fetch(`${restaurantApiBase()}${path}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body || {}),
    });
    return await response.json();
  } catch {
    return { ok: false, reason: "offline" };
  }
}

export default function StaffApp() {
  const [session, setSession] = useState(readSession);
  const [tab, setTab] = useState("home");
  const [box, setBox] = useState(null);
  const [note, setNote] = useState("");
  const [sectionName, setSectionName] = useState("");
  const [pickedTables, setPickedTables] = useState([]);
  const [assignee, setAssignee] = useState("");
  const [offline, setOffline] = useState(false);
  const [qr, setQr] = useState(null);
  const [query, setQuery] = useState("");
  const [appearance, setAppearance] = useState(() => window.localStorage.getItem("nac-staff-appearance") || "dark");
  const [flags, setFlags] = useState(null);
  const [guestQuery, setGuestQuery] = useState("");
  const [guests, setGuests] = useState(null);
  const [guestDetail, setGuestDetail] = useState(null);
  const [revenue, setRevenue] = useState(null);
  const [revenueFrom, setRevenueFrom] = useState("");
  const [revenueTo, setRevenueTo] = useState("");
  const [forecast, setForecast] = useState(null);
  const [automation, setAutomation] = useState(null);
  const [assumptions, setAssumptions] = useState(null);

  useEffect(() => {
    const link = document.querySelector("link[rel='manifest']");
    if (link) link.href = `${process.env.PUBLIC_URL || ""}/staff-manifest.json`;
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register(`${process.env.PUBLIC_URL || ""}/staff-sw.js`).catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (!session?.token) return undefined;
    let stop = false;
    let loading = false;
    async function load() {
      if (loading) return;
      loading = true;
      try {
        const next = await post("/connected/inbox", {}, session.token);
        if (stop) return;
        if (next?.ok) {
          setBox(next);
          setOffline(false);
        } else if (next?.reason === "offline") {
          setOffline(true);
        }
      } finally {
        loading = false;
      }
    }
    load();
    const timer = setInterval(load, 4000);
    const controller = new AbortController();
    fetch(`${restaurantApiBase()}/events`, {
      headers: { authorization: `Bearer ${session.token}` },
      signal: controller.signal,
    }).then(async (response) => {
      if (!response.body) return;
      const reader = response.body.getReader();
      while (!stop) {
        const { done } = await reader.read();
        if (done) break;
        load();
      }
    }).catch(() => {
      if (!stop) setOffline(true);
    });
    return () => {
      stop = true;
      clearInterval(timer);
      controller.abort();
    };
  }, [session]);

  async function signIn(account) {
    const result = await post("/demo-session", { email: account.email, role: account.role });
    if (!result?.token) {
      setNote(result?.reason || "Sign-in failed.");
      return;
    }
    const next = { token: result.token, email: result.email, role: result.role, branchId: result.branchId };
    window.sessionStorage.setItem(TOKEN_KEY, JSON.stringify(next));
    setSession(next);
    setNote("");
  }

  async function run(path, body) {
    const result = await post(path, body, session.token);
    setNote(result?.ok ? "Saved." : (result?.reason || "Not saved."));
    const next = await post("/connected/inbox", {}, session.token);
    if (next?.ok) setBox(next);
  }

  if (!session?.token) {
    return (
      <main className="staff-app">
        <h1>NAC Staff</h1>
        <p>Choose a synthetic local account. Each tab keeps its own session.</p>
        <div className="staff-accounts">
          {LOCAL_DEMO_STAFF.map((account) => (
            <button key={account.email} type="button" onClick={() => signIn(account)}>
              {DUTY_LABELS[account.role] || account.role}
              <small> · {account.email}</small>
            </button>
          ))}
        </div>
        {note ? <p role="status">{note}</p> : null}
      </main>
    );
  }

  const actor = box?.actor || { duties: [], email: session.email, branchId: session.branchId };
  const manages = actor.duties?.includes("manager") || actor.duties?.includes("supervisor");
  const guestDesk = manages || session.role === "host" || actor.duties?.includes("receptionist");
  const needle = query.trim().toLowerCase();
  const mine = (box?.notifications || []).filter((row) => String(row.email).toLowerCase() === session.email.toLowerCase() && (!needle || `${row.kind} ${row.table_id || ""}`.toLowerCase().includes(needle)));

  return (
    <main className="staff-app" data-appearance={appearance}>
      <header className="staff-shell">
        <h1>NAC Staff</h1>
        <p>{actor.duties?.map((duty) => DUTY_LABELS[duty] || duty).join(" · ") || session.role}</p>
        <p>{session.email}</p>
        <p>Branch {session.branchId}. This demo does not switch branches.</p>
        <p role="status">{offline ? "Restaurant API unavailable. Orders and payments are not confirmed." : "Restaurant API connected."}</p>
        <label>Search
          <input aria-label="Search staff work" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <button type="button" onClick={() => {
          const next = appearance === "dark" ? "light" : "dark";
          window.localStorage.setItem("nac-staff-appearance", next);
          setAppearance(next);
        }}>{appearance === "dark" ? "Light appearance" : "Dark appearance"}</button>
        {manages && <button type="button" onClick={async () => setFlags(await post("/connected/intelligence", { action: "flags" }, session.token))}>Feature flags</button>}
        {guestDesk && <button type="button" onClick={async () => setGuests(await post("/connected/intelligence", { action: "searchGuests", query: guestQuery }, session.token))}>Guests</button>}
        {manages && <button type="button" onClick={async () => setRevenue(await post("/connected/intelligence", { action: "commercial", from: revenueFrom, to: revenueTo }, session.token))}>Revenue</button>}
        {manages && <button type="button" onClick={async () => setForecast(await post("/connected/intelligence", { action: "forecast" }, session.token))}>Forecast</button>}
        {manages && <button type="button" onClick={async () => setAutomation(await post("/connected/intelligence", { action: "listAutomations" }, session.token))}>Autopilot</button>}
        {manages && <button type="button" onClick={async () => setAssumptions(await post("/connected/intelligence", { action: "branchAssumptions" }, session.token))}>Restaurant settings</button>}
      </header>
      {guests?.ok && (
        <article className="staff-card" aria-label="Guest directory">
          <h2>Guests</h2>
          <p>Synthetic local profiles. Spend stays hidden unless you are a manager.</p>
          <label>Find a guest
            <input aria-label="Find a guest" value={guestQuery} onChange={(event) => setGuestQuery(event.target.value)} />
          </label>
          <button type="button" onClick={async () => setGuests(await post("/connected/intelligence", { action: "searchGuests", query: guestQuery }, session.token))}>Search guests</button>
          {guests.guests.slice(0, 12).map((guest) => (
            <button key={guest.id} type="button" onClick={async () => setGuestDetail(await post("/connected/intelligence", { action: "guestProfile", guestId: guest.id }, session.token))}>{guest.name}{guest.vip ? ` · ${guest.vip}` : ""}</button>
          ))}
          {guestDetail?.ok && (
            <div>
              <h3>{guestDetail.profile.name}</h3>
              <p>Visits {guestDetail.profile.visits ?? "not shown"} · No-shows {guestDetail.profile.noShows ?? "not shown"}</p>
              <p>Spend {guestDetail.profile.spendStatus === "hidden" ? "hidden" : guestDetail.profile.spendStatus === "simulated_payments" ? `${(guestDetail.profile.spendMinor / 100).toFixed(2)} SAR simulated` : "not recorded"}</p>
              {Object.entries(guestDetail.profile.recorded).map(([key, value]) => <p key={key}>{key}: {value}</p>)}
              <p>Frequent dishes are {guestDetail.profile.inferredLabel}. {guestDetail.profile.inferredDishes.map((dish) => `${dish.name} ${dish.times}`).join(", ") || "None recorded."}</p>
              <p>Recorded preferences stay in the fields above. Dish counts are inferred from orders.</p>
              {(guestDetail.profile.reservations || []).map((row) => (
                <p key={`${row.service_date}-${row.service_time}-${row.status}`}>{row.service_date || "Date not recorded"} {row.service_time || ""} · {row.status} · party {row.party_size ?? "not recorded"}</p>
              ))}
            </div>
          )}
        </article>
      )}
      {revenue?.ok && (
        <article className="staff-card" aria-label="Revenue">
          <h2>Revenue</h2>
          <label>From <input aria-label="Revenue from" type="date" value={revenueFrom} onChange={(event) => setRevenueFrom(event.target.value)} /></label>
          <label>To <input aria-label="Revenue to" type="date" value={revenueTo} onChange={(event) => setRevenueTo(event.target.value)} /></label>
          <p>Period {revenue.periodLabel}. Item sales are not recognized revenue. {revenue.itemSalesStatus}. {revenue.itemSalesMinor == null ? "A line amount is missing, so the total is not shown." : `${(revenue.itemSalesMinor / 100).toFixed(2)} SAR on recorded lines.`}</p>
          <p>{revenue.hoursDefinition} Latest recorded hours are listed. Earlier hours stay in the collected total.</p>
          {(revenue.hours || []).slice(-8).map((hour) => (
            <p key={hour.hour}>{hour.hour}: {(hour.amountMinor / 100).toFixed(2)} SAR · {hour.count} payments</p>
          ))}
          <p>Collected payments {revenue.collectedMinor == null ? "are missing an amount." : `${(revenue.collectedMinor / 100).toFixed(2)} SAR.`} {revenue.collectedLabel}. {revenue.simulated === true ? "These payments are simulated." : revenue.simulated === false ? "A non-simulated payment is included." : "No payments are recorded."}</p>
          <p>Discounts {(revenue.discountMinor / 100).toFixed(2)} SAR · Refunds {(revenue.refundMinor / 100).toFixed(2)} SAR · Complimentary {(revenue.complimentaryMinor / 100).toFixed(2)} SAR · Voids {revenue.voidCount}.</p>
          <p>Category {revenue.categoryStatus}. Channel {revenue.channelStatus}. Profitability {revenue.profitability}.</p>
          <p>{revenue.extraOrderDefinition} {revenue.extraOrderSessions}.</p>
          <p>Turnover {revenue.turnoverStatus}. Spend per guest {revenue.spendPerGuestStatus}.</p>
          {revenue.reservationStatusRatio ? (
            <p>Reservation status ratio {revenue.reservationStatusRatio.seatedOrCompleted} of {revenue.reservationStatusRatio.reservations}. {revenue.reservationStatusRatio.label}.</p>
          ) : <p>No reservations are recorded for a conversion ratio.</p>}
          <p>Guests with a reservation {revenue.guestReturn.guestsWithReservation}. More than one reservation {revenue.guestReturn.guestsWithMoreThanOneReservation}. Source {revenue.guestReturn.source}.</p>
          {revenue.products.map((product) => (
            <p key={product.name}>{product.name}: {product.amountStatus === "recorded_item_lines" ? `${(product.amountMinor / 100).toFixed(2)} SAR` : "amount missing"} · {product.lines} lines</p>
          ))}
        </article>
      )}
      {forecast?.ok && (
        <article className="staff-card" aria-label="Forecast">
          <h2>Forecast</h2>
          <p>Attendance uses reservation covers. Observed days {forecast.observedDays}. {forecast.attendance.ok ? `Expected ${forecast.attendance.expected} by arithmetic mean.` : `${forecast.attendance.reason}. ${forecast.attendance.observations} observations, ${forecast.attendance.required} required.`}</p>
          <p>Sales forecast {forecast.salesForecast.reason}. Staffing {forecast.staffing.reason}. Preparation {forecast.preparation.reason}.</p>
          <p>Nothing here changes the schedule, a purchase, or a bill.</p>
        </article>
      )}
      {automation?.ok && (
        <article className="staff-card" aria-label="Autopilot">
          <h2>Autopilot</h2>
          <p>New rules stay inactive. Financial actions are refused. A simulation writes a history row and does not send a notification.</p>
          <button type="button" onClick={async () => setAutomation(await post("/connected/intelligence", {
            action: "saveAutomation",
            name: "VIP arrival",
            trigger: "reservation_arrived",
            actionKind: "notify",
          }, session.token))}>Save inactive VIP arrival rule</button>
          {automation.rules.length === 0 && <p>No automation rules are stored.</p>}
          {automation.rules.map((rule) => (
            <p key={rule.id}>{rule.name} · {rule.trigger_kind} · {rule.action_kind} · {rule.status}
              <button type="button" onClick={async () => {
                const preview = await post("/connected/intelligence", { action: "simulateAutomation", id: rule.id }, session.token);
                const listed = await post("/connected/intelligence", { action: "listAutomations" }, session.token);
                setAutomation({ ...listed, fired: preview?.fired, duplicate: preview?.duplicate });
              }}>Simulate</button>
            </p>
          ))}
          {automation.runs?.map((run) => <p key={`${run.automation_id}-${run.created_at}`}>{run.result}</p>)}
          {automation.fired != null && <p>Last simulation fired: {automation.fired ? "yes" : "no"}. Duplicate: {automation.duplicate ? "yes" : "no"}.</p>}
        </article>
      )}
      {assumptions?.ok && (
        <article className="staff-card" aria-label="Restaurant settings">
          <h2>Restaurant settings</h2>
          <p>Stored branch settings: {assumptions.storedSettings}. Active service periods: {assumptions.activeServicePeriods.length}. The current NAC configuration was not changed.</p>
          {assumptions.assumptions.map((row) => <p key={row.key}>{row.key}: {row.value} · {row.source}</p>)}
        </article>
      )}
      {flags?.ok && (
        <article className="staff-card" aria-label="Feature flags">
          <h2>Feature flags</h2>
          <p>Guest ordering and guest payments stay off. A missing flag uses the production default, which is off.</p>
          {flags.flags.filter((flag) => ["guest_qr_ordering", "guest_payments", "service_monitoring", "automatic_cleaning"].includes(flag.key)).map((flag) => (
            <p key={flag.key}>{flag.label}: {flag.enabled ? "on" : "off"} · {flag.source}</p>
          ))}
        </article>
      )}
      {offline ? <p role="status">Reconnecting to the restaurant. Confirmed records are unchanged.</p> : null}
      {note ? <p role="status">{note}</p> : null}
      {tab === "home" && (
        <section>
          {(session.role === "manager" || session.role === "administrator") && (
            <RestaurantSettings token={session.token} />
          )}
          <article className="staff-card" aria-label="Needs attention">
            <h2>Needs you</h2>
            <p>{mine.filter((row) => !row.acked_at).length} to acknowledge · {(box?.tasks || []).filter((task) => task.status !== "completed" && task.status !== "cancelled" && (!task.assignee_email || task.assignee_email.toLowerCase() === session.email.toLowerCase())).length} of your open tasks</p>
            {mine.filter((row) => !row.acked_at).slice(0, 3).map((row) => (
              <p key={row.id}>{row.kind}{row.table_id ? ` · table ${row.table_id}` : ""}</p>
            ))}
            {(box?.tasks || []).filter((task) => task.status !== "completed" && task.status !== "cancelled").slice(0, 3).map((task) => (
              <p key={task.id}>{task.kind} · {task.status}{task.table_id ? ` · table ${task.table_id}` : ""}</p>
            ))}
          </article>
          {actor.duties?.includes("waiter") && (
            <article className="staff-card">
              <h2>Waiter</h2>
              <button type="button" className="staff-primary" onClick={() => run("/connected/signal", { kind: "bill_requested", dedupeKey: `bill:${Date.now()}` })}>Request bill</button>
              <button type="button" onClick={() => run("/connected/tasks", { kind: "clean_table", tableId: pickedTables[0] || null, location: "Selected table", priority: "high" })}>Request cleaner</button>
              <button type="button" onClick={() => run("/connected/signal", { kind: "manager_requested", dedupeKey: `manager:${Date.now()}` })}>Request manager</button>
            </article>
          )}
          {(actor.duties?.includes("chef") || actor.duties?.includes("barista")) && (
            <article className="staff-card">
              <h2>Station</h2>
              <button type="button" onClick={() => run("/connected/signal", { kind: "order_delayed", dedupeKey: `delay:${Date.now()}` })}>Report a delay</button>
              <button type="button" onClick={() => run("/connected/signal", { kind: "product_unavailable", dedupeKey: `unavailable:${Date.now()}` })}>Product unavailable</button>
              {actor.duties.includes("barista") && <button type="button" onClick={() => run("/connected/tasks", { kind: "stock", location: "Bar", priority: "normal" })}>Request stock</button>}
              {actor.duties.includes("chef") && <button type="button" onClick={() => run("/connected/tasks", { kind: "equipment", location: "Kitchen", priority: "high" })}>Report equipment</button>}
            </article>
          )}
          {manages && <ServiceIntelligence token={session.token} />}
          {manages && <LiveCommand token={session.token} inbox={box} />}
          {manages && (
            <article className="staff-card">
              <h2>Section</h2>
              <label>Name<input aria-label="Section name" value={sectionName} onChange={(event) => setSectionName(event.target.value)} /></label>
              <div>
                {(box?.tables || []).map((table) => (
                  <button
                    key={table.id}
                    type="button"
                    aria-pressed={pickedTables.includes(table.id)}
                    onClick={() => setPickedTables((current) => (current.includes(table.id) ? current.filter((id) => id !== table.id) : [...current, table.id]))}
                  >
                    {table.label}
                  </button>
                ))}
              </div>
              <label>Employee
                <select aria-label="Section employee" value={assignee} onChange={(event) => setAssignee(event.target.value)}>
                  <option value="">Choose</option>
                  {(box?.staff || []).map((person) => <option key={person.email} value={person.email}>{person.email}</option>)}
                </select>
              </label>
              <button type="button" className="staff-primary" onClick={() => run("/connected/sections", { name: sectionName, tableIds: pickedTables, assignments: assignee ? [{ email: assignee, kind: "primary" }] : [] })}>Save section</button>
              <button type="button" onClick={() => run("/connected/tasks", { kind: "clean_washroom", location: "Washroom", priority: "normal" })}>Request washroom cleaning</button>
              <button type="button" onClick={async () => setQr(await post("/connected/qr", { action: "list", pageOrigin: window.location.origin }, session.token))}>Table QR codes</button>
              {qr?.ok && (
                <div>
                  <p>{qr.suspended ? "Guest ordering is suspended." : "Local demonstration codes. These are not production QR codes."}</p>
                  <button type="button" onClick={async () => setQr(await post("/connected/qr", { action: qr.suspended ? "resume" : "suspend", pageOrigin: window.location.origin }, session.token))}>{qr.suspended ? "Resume guest ordering" : "Suspend guest ordering"}</button>
                  <button type="button" onClick={() => {
                    const page = window.open("", "_blank");
                    if (!page) return;
                    const cards = (qr.codes || []).filter((row) => row.svg).map((row) => `<section><strong>NAC</strong><p>Table ${row.label}</p><p>Local demonstration</p>${row.svg}</section>`).join("");
                    page.document.write(`<html><head><title>NAC table QR codes</title><style>body{font-family:sans-serif}section{break-inside:avoid;display:inline-block;width:240px;margin:12px;text-align:center}svg{width:180px;height:180px}</style></head><body>${cards}</body></html>`);
                    page.document.close();
                    page.print();
                  }}>Print branch QR codes</button>
                  {(qr.codes || []).filter((row) => row.status === "active").slice(0, 6).map((row) => (
                    <article key={row.tableId}>
                      <p>Table {row.label}</p>
                      {row.svg ? <div dangerouslySetInnerHTML={{ __html: row.svg }} /> : null}
                      <button type="button" onClick={async () => {
                        const file = await post("/connected/qr", { action: "png", tableId: row.tableId, pageOrigin: window.location.origin }, session.token);
                        if (!file?.png) return;
                        const link = document.createElement("a");
                        link.href = `data:image/png;base64,${file.png}`;
                        link.download = `nac-table-${row.label}-local.png`;
                        link.click();
                      }}>Download PNG</button>
                      <button type="button" onClick={() => {
                        const blob = new Blob([row.svg], { type: "image/svg+xml" });
                        const link = document.createElement("a");
                        link.href = URL.createObjectURL(blob);
                        link.download = `nac-table-${row.label}-local.svg`;
                        link.click();
                      }}>Download SVG</button>
                      <button type="button" onClick={async () => setQr(await post("/connected/qr", { action: "rotate", tableId: row.tableId, pageOrigin: window.location.origin }, session.token))}>Regenerate</button>
                      <button type="button" onClick={async () => setQr(await post("/connected/qr", { action: "revoke", tableId: row.tableId, pageOrigin: window.location.origin }, session.token))}>Revoke</button>
                    </article>
                  ))}
                </div>
              )}
            </article>
          )}
          <p>{WEB_PUSH_STATUS.reason}</p>
        </section>
      )}
      {tab === "tasks" && (
        <section aria-label="Tasks">
          {(box?.tasks || []).map((task) => {
            const view = {
              branchId: task.branch_id,
              kind: task.kind,
              status: task.status,
              requesterEmail: task.requester_email,
              assigneeEmail: task.assignee_email,
            };
            return (
              <article key={task.id} className="staff-card">
                <h2>{task.kind}</h2>
                <p>{task.status} · {task.location || task.table_id || "No location"} · {task.priority}</p>
                <p>Requested by {task.requester_email}{task.assignee_email ? ` · assigned ${task.assignee_email}` : ""}</p>
                {canChangeTask({ actor, task: view, to: "accepted" }) && <button type="button" onClick={() => run("/connected/tasks/transition", { taskId: task.id, to: "accepted" })}>Accept</button>}
                {canChangeTask({ actor, task: view, to: "in_progress" }) && <button type="button" onClick={() => run("/connected/tasks/transition", { taskId: task.id, to: "in_progress" })}>Start</button>}
                {canChangeTask({ actor, task: view, to: "completed" }) && <button type="button" className="staff-primary" onClick={() => run("/connected/tasks/transition", { taskId: task.id, to: "completed", notes: "Completed" })}>Complete</button>}
                {canChangeTask({ actor, task: view, to: "cancelled" }) && <button type="button" onClick={() => run("/connected/tasks/transition", { taskId: task.id, to: "cancelled" })}>Cancel</button>}
              </article>
            );
          })}
          {(box?.tasks || []).length === 0 && <p>No tasks for this account.</p>}
        </section>
      )}
      {tab === "notifications" && (
        <section aria-label="Notifications">
          <button type="button" onClick={() => run("/connected/read", {})}>Mark read</button>
          {mine.map((row) => (
            <article key={row.id} className="staff-card">
              <h2>{row.kind}</h2>
              <p>{row.table_id || "No table"} · {row.acked_at ? "Acknowledged" : "Needs acknowledgement"}</p>
              {!row.acked_at && <button type="button" className="staff-primary" onClick={() => run("/connected/ack", { id: row.id })}>Acknowledge</button>}
            </article>
          ))}
          {mine.length === 0 && <p>No notifications.</p>}
        </section>
      )}
      {tab === "profile" && (
        <section>
          <article className="staff-card">
            <h2>Profile</h2>
            <p>{session.email}</p>
            <p>Branch {session.branchId}</p>
            <p>Duties {actor.duties?.join(", ") || "none recorded"}</p>
            <button type="button" onClick={() => { window.sessionStorage.removeItem(TOKEN_KEY); setSession(null); }}>Sign out</button>
          </article>
        </section>
      )}
      <nav className="staff-nav" aria-label="Staff">
        {["home", "tasks", "notifications", "profile"].map((id) => (
          <button key={id} type="button" aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
            {id === "home" ? "Home" : id === "tasks" ? "Tasks" : id === "notifications" ? <>Notifications {box?.unread ? <span className="staff-badge">{box.unread}</span> : null}</> : "Profile"}
          </button>
        ))}
      </nav>
    </main>
  );
}
