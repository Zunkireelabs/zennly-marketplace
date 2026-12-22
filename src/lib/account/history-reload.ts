/**
 * Reads the account's booking history again after a booking changed (ZMKT-125, CodeRabbit F5, rounds 2 and 3).
 * One reloader is kept for the page. An answer is dropped only when a NEWER call has already applied its own, so a
 * late old snapshot can't put the old booking back, yet a usable answer still lands if a newer call then fails.
 * A read that fails, throws, or comes back incomplete (`complete` false: a studio was unreachable) is tried once
 * more; every usable answer is applied each time. Resolves true only when the refresh really completed. A call
 * whose answer is dropped reports what the newer call that replaced it ends with; a call for a user who has
 * since changed refreshed nothing, so it is false. False means the list may be behind.
 */
export function createReloader() {
  let started = 0;
  let applied = 0; // the newest call that has applied an answer
  const outcomes = new Map<number, Promise<boolean>>();
  async function run<T>(
    mine: number,
    read: () => Promise<T | null>,
    apply: (fresh: T) => void,
    stillTheSameUser: () => boolean,
    complete: (fresh: T) => boolean
  ): Promise<boolean> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const fresh = await read().catch(() => null);
      if (!stillTheSameUser()) return false;
      if (mine < applied) return outcomes.get(applied)!;
      if (fresh) {
        apply(fresh);
        applied = mine;
        if (complete(fresh)) return true;
      }
    }
    return false;
  }
  return function reload<T>(
    read: () => Promise<T | null>,
    apply: (fresh: T) => void,
    stillTheSameUser: () => boolean,
    complete: (fresh: T) => boolean
  ): Promise<boolean> {
    const mine = ++started;
    const outcome = run(mine, read, apply, stillTheSameUser, complete);
    outcomes.set(mine, outcome);
    return outcome;
  };
}

type Studio = { reachable: boolean };

/** One reload of the connected studios, as the account page runs it: `fetchSlugs` asks the server for these
 * studios, `setResults` is the page's state setter. A studio that doesn't answer keeps what it showed before. */
export function reloadStudios<R extends Studio>(
  reload: ReturnType<typeof createReloader>,
  slugs: string[],
  fetchSlugs: (slugs: string[]) => Promise<Record<string, R> | null>,
  setResults: (update: (prev: Record<string, R> | null) => Record<string, R>) => void,
  stillTheSameUser: () => boolean
): Promise<boolean> {
  const refreshed = new Set<string>(); // studios this reload has already read back reachable
  return reload<Record<string, R>>(
    // The retry asks only for the rest: a re-read of a refreshed studio can come back partial and replace good rows.
    () => {
      const todo = slugs.filter((slug) => !refreshed.has(slug));
      return todo.length === 0 ? Promise.resolve({}) : fetchSlugs(todo);
    },
    (fresh) => {
      slugs.forEach((slug) => fresh[slug]?.reachable && refreshed.add(slug));
      setResults((prev) =>
        Object.fromEntries(
          slugs.flatMap((slug) => {
            const next = fresh[slug]?.reachable ? fresh[slug] : (prev?.[slug] ?? fresh[slug]);
            return next ? [[slug, next]] : [];
          })
        )
      );
    },
    stillTheSameUser,
    // An unreachable or missing studio kept its old data above; that is not a refresh.
    () => slugs.every((slug) => refreshed.has(slug))
  );
}
