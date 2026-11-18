import React, { useEffect, useState } from "react";
import { restaurantApiBase } from "../restaurant/devApi/endpoint";
import { guestCopy } from "../restaurant/guest/arrivalRules";
import "./guestCheckout.css";

const TOKEN_KEY = "nac-guest-token";

function tableCode() {
  if (typeof window === "undefined") return "";
  return new URLSearchParams(window.location.search).get("nac-table") || "";
}

async function post(path, body) {
  const base = restaurantApiBase();
  if (!base) return { ok: false, reason: "guest_ordering_disabled" };
  try {
    const response = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {}),
    });
    return await response.json();
  } catch {
    return { ok: false, reason: "offline" };
  }
}

function money(minor) {
  if (!Number.isInteger(minor)) return "";
  return `${(minor / 100).toFixed(2)} SAR`;
}

export default function GuestCheckout({ isArabic = false }) {
  const code = tableCode();
  const [token, setToken] = useState(() => (typeof window === "undefined" ? "" : window.sessionStorage.getItem(TOKEN_KEY) || ""));
  const [entry, setEntry] = useState(null);
  const [quote, setQuote] = useState(null);
  const [track, setTrack] = useState(null);
  const [form, setForm] = useState({ name: "", phone: "", partySize: "2", language: isArabic ? "ar" : "en", consent: false });
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(Boolean(code));

  useEffect(() => {
    if (!code) return undefined;
    let stop = false;
    post("/guest/self/table", { code }).then((result) => { if (!stop) setEntry(result); });
    return () => { stop = true; };
  }, [code]);

  useEffect(() => {
    if (!token) return undefined;
    let stop = false;
    async function load() {
      const next = await post("/guest/self/quote", { token });
      const dining = await post("/guest/self/track", { token });
      if (stop) return;
      if (next?.ok) setQuote(next);
      if (dining?.sessionId) setTrack(dining);
    }
    load();
    window.addEventListener("nac-guest-basket", load);
    const timer = setInterval(load, 5000);
    return () => {
      stop = true;
      window.removeEventListener("nac-guest-basket", load);
      clearInterval(timer);
    };
  }, [token]);

  if (!code && !token) return null;
  const arabic = form.language === "ar" || isArabic;
  const availability = entry?.availability;
  const seated = Boolean(track?.sessionId);

  async function welcome(event) {
    event.preventDefault();
    const result = await post("/guest/self/welcome", { code, ...form, partySize: Number(form.partySize), marketingConsent: form.consent });
    if (!result?.token) {
      setNote(guestCopy(String(result?.reason || "").replace("table_", ""), arabic) || result?.reason || "Unavailable");
      return;
    }
    window.sessionStorage.setItem(TOKEN_KEY, result.token);
    setToken(result.token);
    setNote("");
  }

  async function confirm(simulate) {
    const result = await post("/guest/self/confirm", { token, idempotencyKey: `guest-${token.slice(0, 12)}`, simulate });
    if (result?.recoverable) {
      const again = await post("/guest/self/confirm", { token, idempotencyKey: `guest-${token.slice(0, 12)}` });
      setTrack(again);
      setNote(again?.ok ? "" : (again?.reason || "Payment needs another try."));
      return;
    }
    setTrack(result);
    setNote(result?.ok ? "" : (result?.reason || "Payment was not confirmed."));
  }

  async function assist(kind) {
    const result = await post("/guest/self/assist", { token, kind });
    setNote(result?.ok ? (arabic ? "وصل الطلب." : "Request sent.") : (result?.reason || "Not sent."));
    const dining = await post("/guest/self/track", { token });
    if (dining?.sessionId) setTrack(dining);
  }

  return (
    <section className="guest-checkout" aria-label={arabic ? "طلب الطاولة" : "Table order"} dir={arabic ? "rtl" : "ltr"}>
      <button type="button" className="guest-checkout-bar" onClick={() => setOpen(true)}>
        {seated
          ? (arabic ? `الطاولة ${track.tableLabel || ""}` : `Table ${track.tableLabel || ""}`)
          : (arabic ? "سلتكم" : "Your basket")}
        <span>{quote?.lines?.length || 0} · {money(quote?.grossMinor)}</span>
      </button>
      {open && (
        <div className="guest-sheet" role="dialog" aria-modal="true" aria-label={arabic ? "الطلب" : "Order"}>
          <button type="button" className="guest-close" onClick={() => setOpen(false)}>{arabic ? "إغلاق" : "Close"}</button>
          <h2>{entry?.label ? (arabic ? `طاولة ${entry.label}` : `Table ${entry.label}`) : (arabic ? "القائمة" : "Menu")}</h2>
          {!token && (
            availability && availability !== "available" ? <p>{guestCopy(availability, arabic)}</p> : (
              <form onSubmit={welcome}>
                <p>{guestCopy("available", arabic)}</p>
                <label>{arabic ? "الاسم" : "Name"}<input value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} required /></label>
                <label>{arabic ? "الجوال" : "Mobile"}<input value={form.phone} inputMode="tel" onChange={(event) => setForm({ ...form, phone: event.target.value })} /></label>
                <label>{arabic ? "عدد الضيوف" : "Party size"}<input value={form.partySize} inputMode="numeric" onChange={(event) => setForm({ ...form, partySize: event.target.value })} /></label>
                <label>{arabic ? "اللغة" : "Language"}
                  <select value={form.language} onChange={(event) => setForm({ ...form, language: event.target.value })}>
                    <option value="en">English</option>
                    <option value="ar">العربية</option>
                  </select>
                </label>
                <label className="guest-consent"><input type="checkbox" checked={form.consent} onChange={(event) => setForm({ ...form, consent: event.target.checked })} />{arabic ? "أوافق على رسائل اختيارية. ليست مطلوبة للطلب." : "Optional messages. Not required to order."}</label>
                <button type="submit" className="guest-primary">{arabic ? "متابعة" : "Continue"}</button>
              </form>
            )
          )}
          {token && !seated && (
            <div>
              {(quote?.lines || []).map((line) => <p key={line.id}>{line.quantity} × {line.name} · {money(line.lineMinor)}</p>)}
              <p>{arabic ? "المجموع" : "Total"} {money(quote?.grossMinor)}</p>
              <p>{arabic ? "ضريبة القيمة المضافة" : "VAT"} {money(quote?.vatMinor)}</p>
              <p>{quote?.receipt}</p>
              <button type="button" className="guest-primary" onClick={() => confirm()}>{arabic ? "ادفع تجريبياً" : "Pay simulated total"}</button>
            </div>
          )}
          {seated && (
            <div>
              <p>{arabic ? "تم تأكيد الجلسة." : "Dining session confirmed."} {track.sessionId}</p>
              <p>{track.receipt || quote?.receipt}</p>
              {(track.items || []).map((item, index) => <p key={`${item.name}-${index}`}>{item.name} · {item.status}</p>)}
              <button type="button" onClick={() => assist("waiter")}>{arabic ? "النادل" : "Waiter"}</button>
              <button type="button" onClick={() => assist("water")}>{arabic ? "ماء" : "Water"}</button>
              <button type="button" onClick={() => assist("cleaning")}>{arabic ? "تنظيف" : "Cleaning"}</button>
              <button type="button" onClick={() => assist("bill")}>{arabic ? "الحساب" : "Bill"}</button>
              {(track.assists || []).map((row) => <p key={row.id}>{row.kind} · {row.status}</p>)}
            </div>
          )}
          {note ? <p role="status">{note}</p> : null}
        </div>
      )}
    </section>
  );
}
