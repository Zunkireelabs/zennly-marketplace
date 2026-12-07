/**
 * Runs once when a Next.js server starts. ZMKT-53: start the live-cache warm-up (Node only; it is
 * switched by WARM_LIVE_CACHE, on by default in production, see warm-live-cache.ts).
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startLiveCacheWarmer } = await import("./lib/booking/warm-live-cache");
  startLiveCacheWarmer();
}
