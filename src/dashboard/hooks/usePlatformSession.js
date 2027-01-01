import { useEffect, useState } from "react";
import { readInitialPlatformSession, subscribePlatformSession, syncPlatformCacheSession } from "../../lib/platformAuth";

/**
 * Shared Supabase session bootstrap for NAC OS surfaces.
 */
export function usePlatformSession() {
  const [session, setSession] = useState(() => {
    const persisted = readInitialPlatformSession();
    // This runs before children can peek a warm cache during the first render.
    syncPlatformCacheSession(persisted);
    return persisted;
  });
  const [checked, setChecked] = useState(Boolean(session));
  const [issue, setIssue] = useState(null);

  useEffect(() => {
    return subscribePlatformSession(({ session: s, checked: c, issue: i }) => {
      setSession(s);
      setChecked(c);
      setIssue(i ?? null);
    });
  }, []);

  return { session, checked, issue };
}
