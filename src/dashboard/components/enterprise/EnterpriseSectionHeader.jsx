import React from "react";

export default function EnterpriseSectionHeader({ kicker, title, subtitle, actions = null }) {
  return (
    <header className="nac-ent-section-head">
      <div>
        {kicker ? <p className="nac-ent-kicker">{kicker}</p> : null}
        <h2 className="nac-ent-title">{title}</h2>
        {subtitle ? <p className="nac-ent-muted">{subtitle}</p> : null}
      </div>
      {actions ? <div className="nac-ent-drill">{actions}</div> : null}
    </header>
  );
}
