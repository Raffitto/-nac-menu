import { useEffect, useState } from "react";

/** True for coarse primary pointers; compact phone-width layouts can opt in as well. */
export default function useCoarsePointer(includeCompactLayout = false) {
  const query = includeCompactLayout ? "(pointer: coarse), (max-width: 768px)" : "(pointer: coarse)";
  const [coarse, setCoarse] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return undefined;
    }
    const mq = window.matchMedia(query);
    const onChange = () => setCoarse(mq.matches);
    onChange();
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    }
    mq.addListener(onChange);
    return () => mq.removeListener(onChange);
  }, [query]);

  return coarse;
}
