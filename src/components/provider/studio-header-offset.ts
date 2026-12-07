/** The studio phone header's height. The photo and the tab bar stick this far down while it shows. */
export const STUDIO_HEADER_H = 60;
/** CSS variable on <html>: 60px while the studio header shows, 0 when it is hidden or at lg. */
export const HEADER_OFFSET_VAR = "--studio-header-offset";
/** Set on <html> (`data-studio-header-active="1"`) while the studio phone header is in use (below lg). */
export const HEADER_ACTIVE_ATTR = "studioHeaderActive";

/**
 * How far below the top the studio header will reach once a jump of `delta` px finishes: the header
 * comes back on any scroll up and hides on scroll down, so an upward jump must leave room for it.
 * 0 when there is no studio header (desktop, the booking page).
 */
export function headerOffsetAfterJump(delta: number): number {
  if (document.documentElement.dataset[HEADER_ACTIVE_ATTR] !== "1") return 0;
  return delta < 0 ? STUDIO_HEADER_H : 0;
}
