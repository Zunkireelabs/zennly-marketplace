/**
 * One bookX call with a deadline that covers the WHOLE response, body included (ZMKT-53 review).
 * fetch() resolves when the headers arrive; a body that then stalls must still give up at
 * `timeoutMs`, or every reader sharing that in-flight read (and the sequential warm-up) waits on it.
 *
 * Resolves to the parsed JSON, or null for a non-2xx answer. Rejects on a network error, a bad
 * body or the deadline: callers already turn any rejection into their own "failed" value.
 */
export async function fetchJsonWithin(url: string, init: RequestInit, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error(`timed out after ${timeoutMs}ms`));
    }, timeoutMs);
  });
  const read = (async () => {
    const res = await fetch(url, { ...init, signal: controller.signal });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  })();
  try {
    return await Promise.race([read, deadline]);
  } finally {
    clearTimeout(timer);
  }
}
