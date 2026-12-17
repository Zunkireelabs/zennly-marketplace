/**
 * Reads the account's booking history again after a booking changed (ZMKT-125, CodeRabbit F5).
 * One reloader is kept for the page, so only the newest call may apply its answer: an older snapshot landing late
 * can't put the old booking back. A read that fails is tried once more. Resolves true once this call's answer is in
 * (or a newer call took over), false when both reads failed.
 */
export function createReloader() {
  let latest = 0;
  return async function reload<T>(read: () => Promise<T | null>, apply: (fresh: T) => void, stillTheSameUser: () => boolean): Promise<boolean> {
    const mine = ++latest;
    for (let attempt = 0; attempt < 2; attempt++) {
      const fresh = await read().catch(() => null);
      if (mine !== latest || !stillTheSameUser()) return true;
      if (fresh) {
        apply(fresh);
        return true;
      }
    }
    return false;
  };
}
