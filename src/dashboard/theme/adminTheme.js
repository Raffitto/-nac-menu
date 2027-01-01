/**
 * Admin shell theme preference.
 * Saved localStorage value wins; otherwise prefers-color-scheme.
 */

import { useCallback, useEffect, useState } from "react";

export const ADMIN_THEME_STORAGE_KEY = "nac-admin-theme";

const listeners = new Set();
let currentTheme = null;

export function systemPrefersDark() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

export function readStoredAdminTheme() {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage?.getItem(ADMIN_THEME_STORAGE_KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

export function resolveAdminTheme() {
  return readStoredAdminTheme() || (systemPrefersDark() ? "dark" : "light");
}

export function applyAdminTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  currentTheme = next;
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", next);
  }
  listeners.forEach((listener) => listener(next));
  return next;
}

export function persistAdminTheme(theme) {
  const next = applyAdminTheme(theme);
  try {
    window.localStorage?.setItem(ADMIN_THEME_STORAGE_KEY, next);
  } catch {
    /* private mode */
  }
  return next;
}

export function getAdminTheme() {
  if (currentTheme === "light" || currentTheme === "dark") return currentTheme;
  return applyAdminTheme(resolveAdminTheme());
}

export function subscribeAdminTheme(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAdminTheme() {
  const [theme, setTheme] = useState(() => getAdminTheme());

  useEffect(() => {
    applyAdminTheme(getAdminTheme());
    const unsubscribe = subscribeAdminTheme(setTheme);
    const media = typeof window !== "undefined" && window.matchMedia
      ? window.matchMedia("(prefers-color-scheme: dark)")
      : null;
    const onScheme = () => {
      if (!readStoredAdminTheme()) applyAdminTheme(resolveAdminTheme());
    };
    media?.addEventListener?.("change", onScheme);
    return () => {
      unsubscribe();
      media?.removeEventListener?.("change", onScheme);
    };
  }, []);

  const toggleTheme = useCallback(() => {
    persistAdminTheme(getAdminTheme() === "dark" ? "light" : "dark");
  }, []);

  return { theme, toggleTheme, setTheme: persistAdminTheme };
}
