import React, { useState } from "react";
import { supabase } from "../../lib/supabase";
import { startDriveOAuth } from "../../lib/askNacVaultApi";

export default function DriveReconnectButton({ label = "Reconnect Google Drive" }) {
  const [status, setStatus] = useState("");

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
      {status ? <span className="nac-p1-muted">{status}</span> : null}
    </span>
  );
}
