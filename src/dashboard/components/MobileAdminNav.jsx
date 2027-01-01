import React from "react";

const PRIMARY = [
  { id: "overview", label: "Overview" },
  { id: "intelligence", label: "Ask NAC" },
  { id: "weekly-reports", label: "Weekly" },
  { id: "finance", label: "Finance" },
  { id: "menu", label: "Menu" },
];

export default function MobileAdminNav({ activeView, onChange, canAccessNav }) {
  const items = PRIMARY.filter((item) => (canAccessNav ? canAccessNav(item.id) : true));
  if (!items.length) return null;

  return (
    <nav className="nac-ent-mobile-nav" aria-label="Primary mobile navigation" data-testid="mobile-admin-nav">
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={"nac-ent-mobile-nav__item" + (activeView === item.id ? " is-active" : "")}
          aria-current={activeView === item.id ? "page" : undefined}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </nav>
  );
}
