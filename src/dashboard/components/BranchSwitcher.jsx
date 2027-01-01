import React from "react";
import { usePlatformFiltersOptional } from "../context/PlatformFiltersContext";
import { useRbacOptional } from "../context/RbacContext";
import { branchDashboardName } from "../config/branchDisplayConfig";

export default function BranchSwitcher() {
  const filters = usePlatformFiltersOptional();
  const rbac = useRbacOptional();
  const options = rbac?.branchFilterOptions || [{ value: "khobar", label: branchDashboardName("khobar") }];
  const value = filters?.branch ?? (options[0]?.value || "khobar");

  if (!filters?.setBranch) return null;

  return (
    <label className="nac-ent-branch-switcher" data-testid="header-branch-switcher">
      <span>Branch</span>
      <select
        value={value == null ? "all" : value}
        onChange={(event) => {
          const next = event.target.value;
          filters.setBranch(next === "all" ? null : next);
        }}
        aria-label="Switch branch"
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}
