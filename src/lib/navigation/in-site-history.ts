/** Set in sessionStorage once the visitor has moved between pages inside the marketplace. */
export const IN_SITE_HISTORY_KEY = "zennly:in-site-history";

/** True once there is a marketplace page behind this one in the tab's history. */
export function hasInSiteHistory(): boolean {
  try {
    return window.sessionStorage.getItem(IN_SITE_HISTORY_KEY) === "1";
  } catch {
    return false;
  }
}
