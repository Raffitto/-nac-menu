import React, { useEffect, useState } from "react";
import {
  guestFactPayload,
  mergePayload,
  priorityDecision,
  reservationSourceDraft,
  RESERVATION_SOURCES,
  servicePeriodDraft,
  verifiedSeatSubmission,
} from "../pro/phase5Reservations";

const SOURCE_LABEL = {
  phone: "Phone",
  walk_in: "Walk-in",
  website: "Website",
  hotel: "Hotel",
  concierge: "Concierge",
};

export function StayDetailsEditor({ reservation, onSaveDuration, onSaveSource, onSaveReservation }) {
  const [minutes, setMinutes] = useState("");
  const [source, setSource] = useState(reservation?.source || "");
  const [party, setParty] = useState(String(reservation?.partySize || ""));
  const [date, setDate] = useState(reservation?.date || "");
  const [time, setTime] = useState(reservation?.time || "");
  useEffect(() => {
    setMinutes("");
    setSource(reservation?.source || "");
    setParty(String(reservation?.partySize || ""));
    setDate(reservation?.date || "");
    setTime(reservation?.time || "");
  }, [reservation?.id, reservation?.source, reservation?.partySize, reservation?.date, reservation?.time]);
  if (!reservation) return null;
  const canEditStay = ["booked", "arrived"].includes(reservation.status);
  const sourceDecision = reservationSourceDraft(source);
  const sourceChanged = sourceDecision.ok && source !== (reservation.source || "");
  const stayChanged = canEditStay && (
    Number(party) !== reservation.partySize
    || (date || "") !== (reservation.date || "")
    || (time || "") !== (reservation.time || "")
  );
  const canSave = (canEditStay && minutes.trim() !== "") || sourceChanged || stayChanged;
  return (
    <form className="desk-edit" aria-label="Reservation details" onSubmit={(event) => {
      event.preventDefault();
      if (stayChanged) onSaveReservation?.({ partySize: Number(party), date: date || null, time: time || null });
      if (canEditStay && minutes.trim() !== "") onSaveDuration(minutes);
      if (sourceChanged) onSaveSource(sourceDecision.source);
    }}>
      {canEditStay && (
        <div className="desk-edit-stay">
          <label>
            Party size
            <input aria-label="Party size" name="party" type="number" min="1" max="99" value={party} onChange={(event) => setParty(event.target.value)} />
          </label>
          <label>
            Date
            <input aria-label="Reservation date" name="date" type="date" value={date} onChange={(event) => setDate(event.target.value)} />
          </label>
          <label>
            Time
            <input aria-label="Reservation time" name="time" value={time} onChange={(event) => setTime(event.target.value)} />
          </label>
          <label>
            Duration
            <input aria-label="Duration in minutes" inputMode="numeric" value={minutes} onChange={(event) => setMinutes(event.target.value)} />
          </label>
        </div>
      )}
      <label>
        Source
        <select aria-label="Reservation source choice" value={source} onChange={(event) => setSource(event.target.value)}>
          <option value="">Not recorded</option>
          {RESERVATION_SOURCES.map((item) => <option key={item} value={item}>{SOURCE_LABEL[item]}</option>)}
        </select>
      </label>
      <button type="submit" disabled={!canSave}>Save details</button>
    </form>
  );
}

export function ServicePeriodForm({ onCreate }) {
  const [name, setName] = useState("");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [active, setActive] = useState(false);
  return (
    <form aria-label="Named service period" onSubmit={(event) => {
      event.preventDefault();
      const decision = servicePeriodDraft({ name, startsAt, endsAt, active });
      if (!decision.ok) {
        onCreate(decision);
        return;
      }
      onCreate(decision);
      setName("");
      setStartsAt("");
      setEndsAt("");
      setActive(false);
    }}>
      <p>A service period is saved only when this form is submitted.</p>
      <label>
        Period name
        <input aria-label="Period name" value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      <label>
        Period starts
        <input aria-label="Period starts" value={startsAt} onChange={(event) => setStartsAt(event.target.value)} placeholder="HH:MM" />
      </label>
      <label>
        Period ends
        <input aria-label="Period ends" value={endsAt} onChange={(event) => setEndsAt(event.target.value)} placeholder="HH:MM" />
      </label>
      <label>
        <input type="checkbox" aria-label="Period is active" checked={active} onChange={(event) => setActive(event.target.checked)} />
        Use this period
      </label>
      <button type="submit">Create service period</button>
    </form>
  );
}

export function WaitlistPriorityControl({ entry, priority, onSave }) {
  const [text, setText] = useState("");
  const shown = priority == null ? "Priority not recorded" : `Priority ${priority}`;
  return (
    <form aria-label={`Waitlist priority form for ${entry.name}`} onSubmit={(event) => {
      event.preventDefault();
      const trimmed = text.trim();
      if (!/^-?\d+$/.test(trimmed)) {
        onSave({ ok: false, reason: "priority_not_recorded" });
        return;
      }
      onSave(priorityDecision(Number(trimmed)));
      setText("");
    }}>
      <span>{shown}</span>
      <label>
        Priority
        <input aria-label={`Priority for ${entry.name}`} inputMode="numeric" value={text} onChange={(event) => setText(event.target.value)} />
      </label>
      <button type="submit">Save priority</button>
      <button type="button" onClick={() => onSave(priorityDecision(null))}>Clear priority</button>
    </form>
  );
}

export function VerifiedSeatsForm({ tables = [], role = "manager", onSubmit }) {
  const [tableId, setTableId] = useState("");
  const [typed, setTyped] = useState("");
  const table = tables.find((row) => row.id === tableId) || null;
  const operational = table && table.capacity === "operational" && Number.isFinite(table.maxSeats) ? table.maxSeats : null;
  return (
    <form aria-label="Surveyed capacity" onSubmit={(event) => {
      event.preventDefault();
      const decision = verifiedSeatSubmission({ role, typed });
      if (!decision.ok || !table) {
        onSubmit({ ...decision, tableId: table?.id || null, copiesOperationalEstimate: false });
        return;
      }
      onSubmit({
        ...decision,
        tableId: table.id,
        copiesOperationalEstimate: false,
        body: { action: "setVerifiedSeats", tableId: table.id, seats: decision.seats },
      });
      setTyped("");
    }}>
      <p>Type the surveyed seat count. An operational estimate is not copied.</p>
      <label>
        Table
        <select aria-label="Table for verified seats" value={tableId} onChange={(event) => {
          setTableId(event.target.value);
          setTyped("");
        }}>
          <option value="">Select a table</option>
          {tables.map((row) => <option key={row.id} value={row.id}>Table {row.label}</option>)}
        </select>
      </label>
      {table && (
        <p>
          {table.capacity === "verified" && Number.isInteger(table.maxSeats)
            ? `Verified seats ${table.maxSeats}.`
            : "Verified seats are not recorded."}
          {operational != null ? ` Operational estimate ${operational}.` : ""}
        </p>
      )}
      <label>
        Verified seats
        <input aria-label="Verified seats" inputMode="numeric" value={typed} onChange={(event) => setTyped(event.target.value)} />
      </label>
      <button type="submit">Save verified seats</button>
    </form>
  );
}

export function GuestProfileEditor({ guest, role, intelligence, onNotice }) {
  const [loaded, setLoaded] = useState(null);
  const [fields, setFields] = useState(emptyFields);
  useEffect(() => {
    let cancelled = false;
    setLoaded(null);
    if (!guest?.id || !intelligence) return undefined;
    intelligence({ action: "guestProfile", guestId: guest.id }).then((result) => {
      if (cancelled) return;
      setLoaded(result);
      const recorded = result?.profile?.recorded || {};
      setFields({
        dietary: recorded.dietary || "",
        allergies: recorded.allergies || "",
        seating: recorded.seating || "",
        vip: recorded.vip === true || recorded.vip === "true" || guest.vip === true,
        birthday: recorded.birthday || "",
        anniversary: recorded.anniversary || "",
        communication: recorded.communication || "",
        notes: recorded.notes || "",
        serviceRecovery: recorded.serviceRecovery || "",
        managementNotes: recorded.managementNotes || "",
      });
    });
    return () => {
      cancelled = true;
    };
  }, [guest, intelligence]);
  if (!guest) return <p>Select a guest.</p>;
  const manager = role === "manager" || role === "administrator";
  function update(key, value) {
    setFields((current) => ({ ...current, [key]: value }));
  }
  const profile = loaded?.profile;
  return (
    <section aria-label="Guest profile editor">
      <h3>{guest.name}</h3>
      {profile && (
        <>
          <p>Visits {profile.visits ?? "not shown"} · No-shows {profile.noShows ?? "not shown"}</p>
          <p>Phone {profile.phone || "not shown"}</p>
          <p>
            Spend {profile.spendStatus === "hidden"
              ? "hidden"
              : profile.spendStatus === "simulated_payments" && Number.isInteger(profile.spendMinor)
                ? `${(profile.spendMinor / 100).toFixed(2)} SAR simulated`
                : "not recorded"}
          </p>
          {(profile.reservations || []).map((row) => (
            <p key={`${row.service_date}-${row.service_time}-${row.status}`}>
              {row.service_date || "Date not recorded"} {row.service_time || ""} · {row.status} · party {row.party_size ?? "not recorded"}
            </p>
          ))}
          <p>Frequent dishes are {profile.inferredLabel}. {(profile.inferredDishes || []).map((dish) => `${dish.name} ${dish.times}`).join(", ") || "None recorded."}</p>
        </>
      )}
      <form onSubmit={async (event) => {
        event.preventDefault();
        const decision = guestFactPayload({ guestId: guest.id, role, fields });
        if (!decision.ok) {
          onNotice?.(decision.reason);
          return;
        }
        const result = await intelligence(decision.body);
        onNotice?.(result?.ok ? "Guest profile saved." : (result?.reason || "guest_not_recorded"));
        if (result?.ok) setLoaded(result);
      }}>
        <label>Dietary<input aria-label="Dietary" value={fields.dietary} onChange={(event) => update("dietary", event.target.value)} /></label>
        <label>Allergies<input aria-label="Allergies" value={fields.allergies} onChange={(event) => update("allergies", event.target.value)} /></label>
        <label>Seating<input aria-label="Seating preference" value={fields.seating} onChange={(event) => update("seating", event.target.value)} /></label>
        <label>
          <input type="checkbox" aria-label="VIP guest" checked={fields.vip === true} onChange={(event) => update("vip", event.target.checked)} />
          VIP
        </label>
        <label>Birthday<input aria-label="Birthday" value={fields.birthday} onChange={(event) => update("birthday", event.target.value)} placeholder="YYYY-MM-DD" /></label>
        <label>Anniversary<input aria-label="Anniversary" value={fields.anniversary} onChange={(event) => update("anniversary", event.target.value)} placeholder="YYYY-MM-DD" /></label>
        <label>Communication<input aria-label="Communication" value={fields.communication} onChange={(event) => update("communication", event.target.value)} /></label>
        <label>Notes<textarea aria-label="Guest notes" value={fields.notes} onChange={(event) => update("notes", event.target.value)} rows={2} /></label>
        <label>Service recovery<textarea aria-label="Service recovery" value={fields.serviceRecovery} onChange={(event) => update("serviceRecovery", event.target.value)} rows={2} /></label>
        {manager ? (
          <label>Management notes<textarea aria-label="Management notes" value={fields.managementNotes} onChange={(event) => update("managementNotes", event.target.value)} rows={2} /></label>
        ) : (
          <p>Management notes stay with the manager.</p>
        )}
        <button type="submit">Save guest profile</button>
      </form>
    </section>
  );
}

export function MergeGuestsForm({ guests = [], role, intelligence, onNotice }) {
  const [keeperId, setKeeperId] = useState("");
  const [duplicateId, setDuplicateId] = useState("");
  if (role !== "manager" && role !== "administrator") {
    return <p>A manager merges duplicate guest profiles. Payments stay on their bills.</p>;
  }
  return (
    <form aria-label="Merge guest profiles" onSubmit={async (event) => {
      event.preventDefault();
      const decision = mergePayload({ role, keeperId, duplicateId });
      if (!decision.ok) {
        onNotice?.(decision.reason);
        return;
      }
      const result = await intelligence(decision.body);
      onNotice?.(result?.ok ? "Profiles merged. Payments stayed on their bills." : (result?.reason || "guest_not_recorded"));
    }}>
      <p>Choose the profile to keep and the duplicate to retire. Historical payments stay on their bills.</p>
      <label>
        Keep
        <select aria-label="Profile to keep" value={keeperId} onChange={(event) => setKeeperId(event.target.value)}>
          <option value="">Select a guest</option>
          {guests.map((guest) => <option key={guest.id} value={guest.id}>{guest.name}</option>)}
        </select>
      </label>
      <label>
        Retire
        <select aria-label="Duplicate profile" value={duplicateId} onChange={(event) => setDuplicateId(event.target.value)}>
          <option value="">Select a guest</option>
          {guests.map((guest) => <option key={guest.id} value={guest.id}>{guest.name}</option>)}
        </select>
      </label>
      <button type="submit">Merge profiles</button>
    </form>
  );
}

const emptyFields = {
  dietary: "",
  allergies: "",
  seating: "",
  vip: false,
  birthday: "",
  anniversary: "",
  communication: "",
  notes: "",
  serviceRecovery: "",
  managementNotes: "",
};
