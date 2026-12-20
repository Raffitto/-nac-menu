import { useEffect, useState } from "react";

export function readKeyboardInset(viewport, innerHeight) {
  if (!viewport || !Number.isFinite(innerHeight)) return 0;
  const covered = innerHeight - Number(viewport.height || 0) - Number(viewport.offsetTop || 0);
  return Math.max(0, Math.round(covered));
}

export default function useKeyboardInset() {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const update = () => {
      setInset(readKeyboardInset(window.visualViewport, window.innerHeight));
    };
    update();
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    return () => {
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  return inset;
}
