import React from "react";
import BranchSwitcher from "./BranchSwitcher";
import SourceHealthPill from "./SourceHealthPill";

export default function AdminShellChrome({ branchId = "khobar", enabled = true }) {
  return (
    <div className="nac-ent-shell-chrome" data-testid="admin-shell-chrome">
      <BranchSwitcher />
      <SourceHealthPill branchId={branchId === "all" || !branchId ? "khobar" : branchId} enabled={enabled} />
    </div>
  );
}
