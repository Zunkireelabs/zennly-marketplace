/**
 * "Last request wins": when the customer changes their mind while a request is still out (service A,
 * then quickly service B), the slow answer for A must not overwrite B's. begin() starts a request and
 * returns its token; the answer is used only while isLatest(token) is still true. invalidate() drops
 * everything in flight (the branch changed, so nothing asked before it applies any more).
 */
export type LatestRequest = {
  begin(): number;
  isLatest(token: number): boolean;
  invalidate(): void;
};

export function createLatestRequest(): LatestRequest {
  let latest = 0;
  return {
    begin: () => ++latest,
    isLatest: (token) => token === latest,
    invalidate: () => {
      latest++;
    },
  };
}
