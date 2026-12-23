import { useSyncExternalStore } from "react";

/** The Christmas theme is on through December only, by the visitor's own clock, so nobody has to remember to remove it. */
export const useChristmas = () => useSyncExternalStore(() => () => {}, () => new Date().getMonth() === 11, () => false);
