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
        <button type="button" onClick={() => { setView("monitor"); run("monitor"); }}>Monitoring</button>
        <button type="button" onClick={() => { setView("checklists"); run("listChecklists"); }}>Checklists</button>
        <button type="button" onClick={() => { setView("handover"); run("listHandovers"); }}>Handover</button>
        <button type="button" onClick={() => { setView("performance"); run("performance"); }}>Performance</button>
        <button type="button" onClick={() => { setView("health"); run("health"); }}>System health</button>
      </div>
      {note ? <p>{note}</p> : null}
      {view === "alerts" && data?.ok && (
        <div>
          <p>Opened {data.counts?.opened ?? 0} · Resolved {data.counts?.resolved ?? 0} · Missing timestamps {data.counts?.missingTime ?? 0}</p>
          <p>{data.courseDelivery === "recorded" ? "Course delivery uses recorded course assignments." : "No sent item has a recorded course yet. Older notes are not treated as course facts."}</p>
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
      {view === "monitor" && data?.ok && (
        <div>
          <p>Monitoring {data.monitor?.enabled ? "running" : "paused"} · every {data.monitor?.interval_seconds || "not recorded"} seconds</p>
          <p>Baseline {data.monitor?.baseline_at || "not recorded yet"} · last run {data.monitor?.last_run_at || "not recorded"}</p>
          <p>{data.monitor?.last_error ? `Last error ${data.monitor.last_error}` : "No monitor error is recorded."}</p>
          <p>The first run after installation records current conditions without notifying staff.</p>
          <button type="button" onClick={() => run("pauseMonitor")}>Pause</button>
          <button type="button" onClick={() => run("resumeMonitor")}>Resume</button>
          <button type="button" onClick={() => run("setMonitorInterval", { intervalSeconds: 60 })}>Check every 60 seconds</button>
        </div>
      )}
      {view === "checklists" && data?.ok && (
        <div>
          <p>No checklist is mandatory. A template stays inactive until a manager activates it.</p>
          <p>Photo files are not stored. A short evidence reference can be saved with a completed item.</p>
          {(data.templates || []).length === 0 && <p>No checklist templates.</p>}
          {(data.templates || []).map((row) => (
            <p key={row.id}>{row.name} · {row.duty} · {row.active ? "active" : "inactive"}</p>
          ))}
          {(data.runs || []).map((row) => (
            <p key={row.id}>{row.name} · {row.display_status} · {row.due_at}</p>
          ))}
          <button type="button" onClick={async () => { await run("saveChecklistTemplate", { name: "Morning readiness", kind: "opening", duty: "manager", itemLabel: "Owner-defined check", scheduleTime: "08:00" }); run("listChecklists"); }}>Save inactive morning template</button>
        </div>
      )}
      {view === "handover" && data?.ok && (
        <div>
          {(data.handovers || []).length === 0 && <p>No handover is recorded.</p>}
          {(data.handovers || []).map((row) => (
            <div key={row.id}>
              <p>{row.outgoing_email} · {row.acknowledged_at ? `acknowledged by ${row.acknowledged_by}` : "awaiting acknowledgement"}</p>
              <p>Occupied tables {row.snapshot?.occupiedTables ?? "not recorded"} · open bills {row.snapshot?.openBills ?? "not recorded"} · shift {row.snapshot?.cashierShift || "not recorded"}</p>
              {row.note ? <p>{row.note}</p> : null}
              {!row.acknowledged_at && <button type="button" onClick={async () => { await run("acknowledgeHandover", { handoverId: row.id }); run("listHandovers"); }}>Acknowledge</button>}
            </div>
          ))}
          <button type="button" onClick={async () => { await run("createHandover", { note: "Local handover note." }); run("listHandovers"); }}>Create handover from current records</button>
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
          <p>Monitor {data.monitor?.enabled ? "running" : data.monitor ? "paused" : "not recorded"} · last run {data.monitor?.last_run_at || "not recorded"}</p>
        </div>
      )}
    </article>
  );
}
