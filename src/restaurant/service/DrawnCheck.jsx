import React from "react";

export default function DrawnCheck({ show }) {
  if (!show) return null;
  return (
    <svg className="svc-check" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="13" />
      <path d="M9 16.5 14 21.5 23 11" />
    </svg>
  );
}

export function confirmationDrawn(text) {
  return /\bis seated\b|Sent\.|were sent|Items marked served/i.test(String(text || ""));
}
