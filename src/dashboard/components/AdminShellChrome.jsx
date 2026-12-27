import React from "react";
import BranchSwitcher from "./BranchSwitcher";
import SourceHealthPill from "./SourceHealthPill";
import { navigateAdminView } from "../lib/adminNavigate";
import { useRbacOptional } from "../context/RbacContext";
import { usePlatformFiltersOptional } from "../context/PlatformFiltersContext";

export default function AdminShellChrome({ branchId = "khobar", enabled = true }) {
  const rbac = useRbacOptional();
  const filters = usePlatformFiltersOptional();
  const canNetwork = Boolean(rbac?.canAccessAllBranches?.());

  return (
    <div className="nac-ent-shell-chrome" data-testid="admin-shell-chrome">
      <div className="nac-ent-shell-chrome__left">
        <BranchSwitcher />
        {canNetwork ? (
          <button
            type="button"
            className={"nac-ent-btn nac-ent-btn--secondary" + (!filters?.branch ? " is-active" : "")}
            onClick={() => filters?.setBranch?.(null)}
            data-testid="network-overview-toggle"
          >
            Network overview
          </button>
        ) : null}
      </div>
      <div className="nac-ent-shell-chrome__right">
        <button type="button" className="nac-ent-btn nac-ent-btn--secondary" onClick={() => navigateAdminView("intelligence")}>
          Ask NAC
        </button>
        <button type="button" className="nac-ent-btn nac-ent-btn--secondary" onClick={() => navigateAdminView("weekly-reports")}>
          Reports
        </button>
        <SourceHealthPill branchId={branchId === "all" || !branchId ? "khobar" : branchId} enabled={enabled} />
      </div>
    </div>
  );
}
