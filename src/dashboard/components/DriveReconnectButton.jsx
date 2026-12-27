import React, { useState } from "react";
import { supabase } from "../../lib/supabase";
import { startDriveOAuth } from "../../lib/askNacVaultApi";
import { markDriveOAuthPending } from "../../lib/driveOAuthCallback";
import { useDriveSyncState } from "../hooks/useDriveSyncState";

function driveOAuthReturnView(fallback = "overview") {
  try {
    return new URLSearchParams(window.location.search).get("view") || fallback;
  } catch {
    return fallback;
  }
}

export default function DriveReconnectButton({ label = "Reconnect Google Drive" }) {
  const [status, setStatus] = useState("");
  const { syncState } = useDriveSyncState({ enabled: true });

  async function onReconnect() {
    setStatus("Opening Google Drive reconnect…");
    try {
      const sessionRes = await supabase?.auth?.getSession?.();
      const session = sessionRes?.data?.session || null;
      if (!session) {
        setStatus("Sign in to reconnect Google Drive.");
        return;
      }
      const result = await startDriveOAuth(session);
      if (!result.ok || !result.authorizeUrl) {
        setStatus(result.error || "Drive reconnect is unavailable.");
        return;
      }
      markDriveOAuthPending({ returnView: driveOAuthReturnView("overview") });
      window.location.href = result.authorizeUrl;
    } catch {
      setStatus("Drive reconnect is unavailable.");
    }
  }

  return (
    <span className="nac-drive-reconnect">
      <button type="button" className="nac-pc-btn" onClick={onReconnect} data-testid="drive-reconnect-btn">
        {label}
      </button>
      {status ? <span className="nac-p1-muted">{status}</span> : (
        <span className="nac-p1-muted" data-testid="drive-reconnect-state">{syncState.label}</span>
      )}
    </span>
  );
}
