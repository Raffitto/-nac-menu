import { useEffect, useState } from "react";

export function readKeyboardInset(viewport, innerHeight) {
  if (!viewport || !Number.isFinite(innerHeight)) return 0;
  const covered = innerHeight - Number(viewport.height || 0) - Number(viewport.offsetTop || 0);
  return Math.max(0, Math.round(covered));
}

function editorFieldFocused() {
  if (typeof document === "undefined") return false;
  const active = document.activeElement;
  if (!active) return false;
  const tag = String(active.tagName || "").toLowerCase();
  return tag === "input" || tag === "textarea" || Boolean(active.isContentEditable);
}

export default function useKeyboardInset() {
  const [inset, setInset] = useState(0);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const update = () => {
      setInset(
        editorFieldFocused()
          ? readKeyboardInset(window.visualViewport, window.innerHeight)
          : 0,
      );
    };
    update();
    window.visualViewport?.addEventListener("resize", update);
    window.visualViewport?.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    window.addEventListener("focusin", update);
    window.addEventListener("focusout", update);
    return () => {
      window.visualViewport?.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      window.removeEventListener("focusin", update);
      window.removeEventListener("focusout", update);
    };
  }, []);

  return inset;
}
