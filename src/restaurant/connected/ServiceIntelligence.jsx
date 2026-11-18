import React, { useState } from "react";
import { restaurantApiBase } from "../devApi/endpoint";

async function post(path, body, token) {
  const response = await fetch(`${restaurantApiBase()}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body || {}),
  });
  return response.json();
}

function secondsLabel(value) {
  if (!Number.isFinite(value)) return "Not recorded";
  return `${value} seconds`;
}

export default function ServiceIntelligence({ token }) {
  const [view, setView] = useState("alerts");
  const [data, setData] = useState(null);
  const [sessions, setSessions] = useState([]);
  const [note, setNote] = useState("");

  async function run(action, extra = {}) {
    const result = await post("/connected/intelligence", { action, ...extra }, token);
    setData(result);
    setNote(result?.ok ? "" : (result?.reason || "Not available"));
    if (action === "evaluate") {
      const response = await fetch(`${restaurantApiBase()}/state`, { headers: { authorization: `Bearer ${token}` } });
      const state = await response.json();
      setSessions((state.state?.sessions || []).filter((row) => row.status === "open"));
    }
    return result;
  }

  const alerts = (data?.alerts || []).filter((row) => !row.resolved_at);
  const timeline = data?.steps || [];

  return (
    <article className="staff-card" aria-label="Service intelligence">
      <h2>Service intelligence</h2>
      <div>
        <button type="button" onClick={() => { setView("alerts"); run("evaluate"); }}>Check service</button>
        <button type="button" onClick={() => { setView("performance"); run("performance"); }}>Performance</button>
        <button type="button" onClick={() => { setView("health"); run("health"); }}>System health</button>
      </div>
      {note ? <p>{note}</p> : null}
      {view === "alerts" && data?.ok && (
        <div>
          <p>Opened {data.counts?.opened ?? 0} · Resolved {data.counts?.resolved ?? 0} · Missing timestamps {data.counts?.missingTime ?? 0}</p>
          <p>Course delivery is not recorded on sent items.</p>
          {alerts.length === 0 && <p>No open service alerts.</p>}
          {alerts.slice(0, 12).map((row) => (
            <p key={row.id}>{row.kind} · {row.level} · {row.detail}</p>
          ))}
          <label>Session
            <select aria-label="Timeline session" onChange={(event) => { setView("timeline"); run("timeline", { sessionId: event.target.value }); }}>
              <option value="">Choose</option>
              {sessions.map((row) => <option key={row.id} value={row.id}>{row.tableId || row.id}</option>)}
            </select>
          </label>
        </div>
      )}
      {view === "timeline" && (
        <div>
          <h3>Session timeline</h3>
          {timeline.length === 0 && <p>No persisted timeline steps for this session.</p>}
          {timeline.map((step, index) => (
            <p key={`${step.kind}-${index}`}>{step.kind}{step.at ? ` · ${step.at}` : ""}{step.actor ? ` · ${step.actor}` : ""}</p>
          ))}
        </div>
      )}
      {view === "performance" && data?.ok && (
        <div>
          <p>Order acceptance {secondsLabel(data.acceptance?.averageSeconds)} · {data.acceptance?.samples ?? 0} samples</p>
          <p>Preparation {secondsLabel(data.preparation?.averageSeconds)} · {data.preparation?.samples ?? 0} samples</p>
          <p>Collection {secondsLabel(data.collection?.averageSeconds)} · {data.collection?.samples ?? 0} samples</p>
          <p>Assistance response {secondsLabel(data.assistance?.averageSeconds)} · {data.assistance?.samples ?? 0} samples</p>
          <p>Cleaning {secondsLabel(data.cleaning?.averageSeconds)} · {data.cleaning?.samples ?? 0} samples</p>
          <p>Tasks completed {data.tasksCompleted}</p>
          <p>{data.note}</p>
        </div>
      )}
      {view === "health" && data?.ok && (
        <div>
          <p>Environment {data.environment} · production {String(data.production)}</p>
          <p>API {data.api} · database {data.database} · events {data.events}</p>
          <p>Unacknowledged notifications {data.notificationsUnacknowledged}</p>
          <p>Guest ordering {String(data.guestOrdering)} · guest payments {String(data.guestPayments)}</p>
          <p>Payment simulation on · captured {String(data.paymentCaptured)} · Foodics {data.foodics}</p>
          <p>Open alerts {data.pendingAlerts} · rejected payments {data.rejectedPayments}</p>
        </div>
      )}
    </article>
  );
}
