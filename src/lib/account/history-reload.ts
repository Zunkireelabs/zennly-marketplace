/**
 * Reads the account's booking history again after a booking changed (ZMKT-125, CodeRabbit F5, round 2).
 * One reloader is kept for the page. An answer is dropped only when a NEWER call has already applied its own, so a
 * late old snapshot can't put the old booking back, yet a usable answer still lands if a newer call then fails.
 * A read that fails, throws, or comes back incomplete (`complete` false: a studio was unreachable) is tried once
 * more; every usable answer is applied each time. Resolves true when every requested studio refreshed, or when a
 * newer call already applied (that call owns the outcome); false when both tries left something un-refreshed
 * (or a failed read), so the caller can say the list may be behind.
 */
export function createReloader() {
  let started = 0;
  let applied = 0; // the newest call that has applied an answer
  return async function reload<T>(
    read: () => Promise<T | null>,
    apply: (fresh: T) => void,
    stillTheSameUser: () => boolean,
    complete: (fresh: T) => boolean
  ): Promise<boolean> {
    const mine = ++started;
    for (let attempt = 0; attempt < 2; attempt++) {
      const fresh = await read().catch(() => null);
      if (mine < applied || !stillTheSameUser()) return true;
      if (fresh) {
        apply(fresh);
        applied = mine;
        if (complete(fresh)) return true;
      }
    }
    return false;
  };
}
