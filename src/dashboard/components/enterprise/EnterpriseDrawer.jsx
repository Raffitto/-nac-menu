import React, { useEffect } from "react";
import { X } from "lucide-react";

export default function EnterpriseDrawer({
  open,
  title,
  kicker = "On demand",
  onClose,
  children,
  footer = null,
  testId = "enterprise-drawer",
  labelledBy,
}) {
  useEffect(() => {
    if (!open || typeof window === "undefined") return undefined;
    const onKey = (event) => {
      if (event.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="nac-ent-drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose?.();
      }}
    >
      <aside
        className="nac-ent-drawer"
        role="dialog"
        aria-modal="true"
        aria-label={labelledBy ? undefined : title}
        aria-labelledby={labelledBy}
        data-testid={testId}
      >
        <header className="nac-ent-drawer__head">
          <div>
            <p className="nac-ent-kicker">{kicker}</p>
            <h2 id={labelledBy} className="nac-ent-title">{title}</h2>
          </div>
          <button type="button" className="nac-ent-btn nac-ent-btn--secondary" onClick={() => onClose?.()} aria-label={"Close " + title}>
            <X size={14} /> Close
          </button>
        </header>
        <div className="nac-ent-drawer__body">{children}</div>
        {footer ? <footer className="nac-ent-drawer__footer">{footer}</footer> : null}
      </aside>
    </div>
  );
}
