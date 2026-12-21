import React, { useEffect, useState } from "react";
import { PIN_LENGTH, pinComplete, pinDigits } from "./pinPad";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "0", "clear"];

export default function PinPad({
  title = "Enter your login PIN",
  onComplete,
  onSync,
  onCancel,
  message = "",
  shake = false,
  branchLabel = "",
  syncing = false,
  busy = false,
  onRegister,
  confirmLabel = "",
  appearance = "light",
  onToggleAppearance = null,
}) {
  const [digits, setDigits] = useState("");

  useEffect(() => {
    if (shake) setDigits("");
  }, [shake]);

  useEffect(() => {
    setDigits("");
  }, [title]);

  function press(key) {
    if (busy) return;
    const next = pinDigits(digits, key);
    if (!confirmLabel && pinComplete(next) && key !== "clear") {
      setDigits("");
      onComplete(next);
      return;
    }
    setDigits(next);
  }

  return (
    <section className={`nac-pin${shake ? " is-shake" : ""}`} aria-label="Staff PIN" data-appearance={appearance}>
      <img className="nac-pin-mark" src={appearance === "dark" ? "/nac-logo-on-teal.svg" : "/nac-logo.svg"} alt="NAC" />
      <h1>{title}</h1>
      {onToggleAppearance ? (
        <button type="button" className="nac-pin-appearance" aria-pressed={appearance === "dark"} onClick={onToggleAppearance}>
          {appearance === "dark" ? "Light" : "Dark"}
        </button>
      ) : null}
      <div className="nac-pin-dots" aria-label={`${digits.length} of ${PIN_LENGTH} digits`}>
        {Array.from({ length: PIN_LENGTH }, (_, index) => (
          <span key={index} className={index < digits.length ? "is-on" : ""} />
        ))}
      </div>
      <div className="nac-pin-keys" role="group" aria-label="PIN keypad">
        {KEYS.map((key) => (
          <button
            key={key}
            type="button"
            className={key === "0" ? "is-zero" : key === "clear" ? "is-clear" : ""}
            aria-label={key === "clear" ? "Clear" : key}
            onClick={() => press(key)}
          >
            {key === "clear" ? "C" : key}
          </button>
        ))}
      </div>
      {confirmLabel ? (
        <button type="button" className="nac-pin-sync" disabled={!pinComplete(digits) || busy} onClick={() => {
          const pin = digits;
          setDigits("");
          onComplete(pin);
        }}
        >
          {confirmLabel}
        </button>
      ) : null}
      {message ? <p className="nac-pin-message" role="status">{message}</p> : <p className="nac-pin-message" />}
      {onRegister ? (
        <button type="button" className="nac-pin-sync" onClick={onRegister} disabled={busy}>
          Register this device
        </button>
      ) : null}
      {onSync ? (
        <button type="button" className="nac-pin-sync" onClick={onSync} disabled={syncing || busy}>
          {syncing ? "Syncing" : "Sync Users"}
        </button>
      ) : null}
      {onCancel ? (
        <button type="button" className="nac-pin-sync" onClick={onCancel}>Cancel</button>
      ) : null}
      <p className="nac-pin-branch">{branchLabel}</p>
    </section>
  );
}
