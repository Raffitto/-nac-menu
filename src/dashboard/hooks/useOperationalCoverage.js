import { useCallback, useEffect, useRef, useState } from "react";
import { fetchOperationalCoverage } from "../services/operationalCoverageService";

export function useOperationalCoverage({ branchId = "khobar", enabled = true } = {}) {
  const [coverage, setCoverage] = useState(null);
  const [loading, setLoading] = useState(Boolean(enabled));
  const [error, setError] = useState(null);
  const reqIdRef = useRef(0);

  const load = useCallback(async () => {
    if (!enabled) return;
    const reqId = ++reqIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await fetchOperationalCoverage({ branchId });
      if (reqId !== reqIdRef.current) return;
      setCoverage(result);
    } catch (err) {
      if (reqId !== reqIdRef.current) return;
      setError(err?.message || "Unable to load source coverage.");
    } finally {
      if (reqId === reqIdRef.current) setLoading(false);
    }
  }, [branchId, enabled]);

  useEffect(() => {
    load();
  }, [load]);

  return { coverage, loading, error, reload: load };
}
