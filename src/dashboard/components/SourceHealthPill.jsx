import React, { useState } from "react";
import { useDriveSyncState } from "../hooks/useDriveSyncState";
import { useOperationalCoverage } from "../hooks/useOperationalCoverage";
import { compactSourceHealth } from "../services/sourceHealthModel";
import { invalidateDashboardQueryCache } from "../services/dashboardQueryCache";
import EnterpriseStatusPill from "./enterprise/EnterpriseStatusPill";
import DataSourceHealthDrawer from "./DataSourceHealthDrawer";

export default function SourceHealthPill({ branchId = "khobar", enabled = true }) {
  const [open, setOpen] = useState(false);
  const { syncState, raw, reload: reloadSync } = useDriveSyncState({ enabled });
  const { coverage, loading, error, reload: reloadCoverage } = useOperationalCoverage({ branchId, enabled });
  const health = compactSourceHealth({ syncState, coverage });

  const refresh = () => {
    invalidateDashboardQueryCache();
    reloadSync();
    reloadCoverage({ bypass: true });
  };

  return (
    <>
      <EnterpriseStatusPill label={health.label} onClick={() => setOpen(true)} />
      <DataSourceHealthDrawer
        open={open}
        onClose={() => setOpen(false)}
        branchId={branchId}
        coverage={coverage}
        loading={loading}
        error={error}
        syncState={syncState}
        rawSync={raw}
        onRefresh={refresh}
      />
    </>
  );
}
