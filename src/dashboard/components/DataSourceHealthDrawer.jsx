import React from "react";
import EnterpriseDrawer from "./enterprise/EnterpriseDrawer";
import DataSourceCoverageSummary from "./DataSourceCoverageSummary";
import DriveReconnectButton from "./DriveReconnectButton";

export default function DataSourceHealthDrawer({
  open,
  onClose,
  branchId = "khobar",
  coverage,
  loading,
  error,
  syncState,
  rawSync,
  onRefresh,
}) {
  const latestRun = rawSync?.latestRun || rawSync?.latest_run || null;
  const folders = rawSync?.folders || rawSync?.folderStatus || [];

  return (
    <EnterpriseDrawer
      open={open}
      onClose={onClose}
      title="Data & Source Health"
      kicker="Progressive disclosure"
      testId="data-source-health-drawer"
      footer={(
        <div className="nac-ent-drill">
          {onRefresh ? (
            <button type="button" className="nac-ent-btn" onClick={onRefresh} data-testid="source-health-refresh">
              Refresh connected sources
            </button>
          ) : null}
          <DriveReconnectButton label="Reconnect Google Drive" />
        </div>
      )}
    >
      <p className="nac-ent-muted">
        Reconciliation evidence, Drive sync, folder status, and manual refresh stay here so manager dashboards remain calm.
      </p>
      <p className="nac-ent-muted" data-testid="drawer-drive-sync-state">
        Google Drive: {syncState?.label || "Connecting"}
        {syncState?.reason ? " · " + syncState.reason : ""}
      </p>

      {latestRun ? (
        <article className="nac-ent-surface nac-ent-drawer-card">
          <h3>Latest Drive sync run</h3>
          <p>Status: {latestRun.status || "Unavailable"}</p>
          <p>Updated: {latestRun.updated_at || latestRun.finished_at || latestRun.started_at || "Unavailable"}</p>
          {latestRun.id ? <p className="nac-ent-muted">Run ID: {latestRun.id}</p> : null}
          {latestRun.folder_id ? <p className="nac-ent-muted">Folder ID: {latestRun.folder_id}</p> : null}
        </article>
      ) : (
        <p className="nac-ent-muted">Latest Drive sync run: Unavailable</p>
      )}

      {Array.isArray(folders) && folders.length ? (
        <article className="nac-ent-surface nac-ent-drawer-card">
          <h3>Folder status</h3>
          <ul>
            {folders.slice(0, 12).map((folder) => (
              <li key={folder.id || folder.folder_id || folder.name}>
                {folder.name || folder.folder_name || folder.id}: {folder.status || folder.last_status || "Unavailable"}
              </li>
            ))}
          </ul>
        </article>
      ) : null}

      <DataSourceCoverageSummary
        branchId={branchId}
        coverage={coverage}
        loading={loading}
        error={error}
        showReconnect={false}
        stacked
      />
    </EnterpriseDrawer>
  );
}
