import React, { useEffect, useState } from "react";
import { restaurantApiBase } from "../devApi/endpoint";
import { PHASE5_TEMPLATES } from "../pro/phase5Config.js";
import { settingDecision } from "../pro/phase4.js";

const CURRENCY_LOCK = settingDecision("currency");
const TAX_LOCK = settingDecision("tax_rate");
const NAME_LOCK = settingDecision("name");
const EMPTY = { ok: true, empty: true, settings: {}, periods: [], templates: [] };

async function post(body, token) {
  try {
    const response = await fetch(`${restaurantApiBase()}/connected/intelligence`, {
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

export default function RestaurantSettings({ token = "", state = null, onAction = null }) {
  const [remote, setRemote] = useState(null);
  const [configNote, setConfigNote] = useState("");
  const [draft, setDraft] = useState(() => ({
    logo_color: state?.settings?.logo_color || "",
    language: state?.settings?.language || "",
    timezone: state?.settings?.timezone || "",
    preparation_threshold_minutes: state?.settings?.preparation_threshold_minutes ?? "",
    notification_policy: state?.settings?.notification_policy || "",
  }));
  const [period, setPeriod] = useState({ name: "", startsAt: "", endsAt: "" });
  const [note, setNote] = useState("");
  const [sandboxNote, setSandboxNote] = useState("");
  const view = state || remote || EMPTY;

  useEffect(() => {
    if (state || !token) return undefined;
    let stop = false;
    post({ action: "restaurantConfig" }, token).then((result) => {
      if (stop) return;
      if (result?.ok && result.settings) {
        setRemote(result);
        setConfigNote("");
      } else {
        setConfigNote(result?.reason || "offline");
      }
    });
    return () => {
      stop = true;
    };
  }, [state, token]);

  async function send(body) {
    const result = onAction ? await onAction(body) : await post(body, token);
    setNote(result?.ok ? "Saved for this branch." : (result?.reason || "Not saved."));
    if (body.action === "runSandbox" && result) {
      setSandboxNote(`Sandbox tasks created ${result.sandboxTasksCreated ?? 0}. Live tasks created ${result.liveTasksCreated ?? 0}. Notifications sent ${result.notificationsSent ?? 0}.`);
    }
    if (!onAction && token && result?.ok) {
      const next = await post({ action: "restaurantConfig" }, token);
      if (next?.ok && next.settings) setRemote(next);
    }
    return result;
  }

  function setField(key, value) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  return (
    <article className="staff-card restaurant-settings" aria-label="Restaurant configuration">
      <h2>Restaurant configuration</h2>
      <p>{view.empty ? "No branch settings are saved." : "Saved branch settings are shown below. Currency and tax stay locked."}</p>
      <p>
        {configNote
          ? `Service day was not read (${configNote}).`
          : view.serviceDay?.start
            ? `Business day starts at ${view.serviceDay.start} ${view.serviceDay.timeZone}. A time before that stays on the previous business date.`
            : "No service-day boundary is configured for this branch."}
      </p>
      <label>
        Restaurant display name
        <input aria-label="Restaurant display name" value="NAC" disabled />
      </label>
      <p>Display name is locked: {NAME_LOCK.reason}</p>
      <p data-testid="currency-lock">Currency is locked: {CURRENCY_LOCK.reason}</p>
      <p data-testid="tax-lock">Tax is locked: {TAX_LOCK.reason}. A tax change does not rewrite bills.</p>

      <label>
        Logo color
        <input aria-label="Logo color" value={draft.logo_color} placeholder="#1e4a38" onChange={(event) => setField("logo_color", event.target.value)} />
      </label>
      <button type="button" onClick={() => send({ action: "saveBranchSetting", key: "logo_color", value: draft.logo_color })}>Save logo color</button>

      <label>
        Language
        <input aria-label="Language" value={draft.language} placeholder="en" onChange={(event) => setField("language", event.target.value)} />
      </label>
      <button type="button" onClick={() => send({ action: "saveBranchSetting", key: "language", value: draft.language })}>Save language</button>

      <label>
        Timezone
        <input aria-label="Timezone" value={draft.timezone} placeholder="Asia/Riyadh" onChange={(event) => setField("timezone", event.target.value)} />
      </label>
      <button type="button" onClick={() => send({ action: "saveBranchSetting", key: "timezone", value: draft.timezone })}>Save timezone</button>

      <label>
        Preparation threshold minutes
        <input
          aria-label="Preparation threshold minutes"
          inputMode="numeric"
          value={draft.preparation_threshold_minutes}
          onChange={(event) => setField("preparation_threshold_minutes", event.target.value === "" ? "" : Number(event.target.value))}
        />
      </label>
      <button type="button" onClick={() => send({ action: "saveBranchSetting", key: "preparation_threshold_minutes", value: draft.preparation_threshold_minutes })}>Save preparation threshold</button>

      <label>
        Notification policy
        <input aria-label="Notification policy" value={draft.notification_policy} placeholder="manager_only" onChange={(event) => setField("notification_policy", event.target.value)} />
      </label>
      <button type="button" onClick={() => send({ action: "saveBranchSetting", key: "notification_policy", value: draft.notification_policy })}>Save notification policy</button>

      {!view.empty && (
        <div aria-label="Saved settings">
          <h3>Saved settings</h3>
          {Object.entries(view.settings).map(([key, value]) => (
            <p key={key}>{key}: {String(value)}</p>
          ))}
        </div>
      )}

      <h3>Service periods</h3>
      <p>A new period stays inactive until a manager sets it active.</p>
      {view.periods.length === 0 && <p>No service periods are configured.</p>}
      {view.periods.map((row) => (
        <p key={row.id}>
          {row.name} · {row.starts_at}–{row.ends_at} · {row.active ? "active" : "inactive"}
          {!row.active && (
            <button type="button" onClick={() => send({ action: "setServicePeriodActive", id: row.id, active: true })}>
              Set {row.name} active
            </button>
          )}
        </p>
      ))}
      <label>
        Period name
        <input aria-label="Period name" value={period.name} onChange={(event) => setPeriod((current) => ({ ...current, name: event.target.value }))} />
      </label>
      <label>
        Period starts
        <input aria-label="Period starts" value={period.startsAt} placeholder="18:00" onChange={(event) => setPeriod((current) => ({ ...current, startsAt: event.target.value }))} />
      </label>
      <label>
        Period ends
        <input aria-label="Period ends" value={period.endsAt} placeholder="23:00" onChange={(event) => setPeriod((current) => ({ ...current, endsAt: event.target.value }))} />
      </label>
      <button
        type="button"
        onClick={() => send({ action: "createServicePeriod", name: period.name, startsAt: period.startsAt, endsAt: period.endsAt, active: false })}
      >
        Create inactive service period
      </button>

      <h3>Automation templates</h3>
      <p>Templates stay inactive. Activation needs owner approval. Financial templates are rejected.</p>
      {PHASE5_TEMPLATES.map((template) => {
        const stored = (view.templates || []).find((row) => row.name === template.name);
        return (
          <p key={template.key}>
            {template.name}: {stored ? stored.status : "not stored"}
            <button type="button" onClick={() => send({ action: "createTemplate", templateKey: template.key, status: "inactive" })}>
              Save {template.name} inactive
            </button>
            {stored?.id && (
              <button type="button" onClick={() => send({ action: "runSandbox", automationId: stored.id, title: stored.name, duplicateKey: `sandbox:${stored.id}` })}>
                Run {template.name} sandbox
              </button>
            )}
          </p>
        );
      })}
      {sandboxNote ? <p role="status">{sandboxNote}</p> : null}
      {note ? <p role="status">{note}</p> : null}
    </article>
  );
}
