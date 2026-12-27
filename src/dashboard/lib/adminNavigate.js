export const NAC_ADMIN_NAVIGATE_EVENT = "nac-admin-navigate";

export function navigateAdminView(viewId) {
  if (typeof window === "undefined" || !viewId) return;
  window.dispatchEvent(new CustomEvent(NAC_ADMIN_NAVIGATE_EVENT, { detail: { viewId } }));
}
