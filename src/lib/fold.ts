/** Lower case without Latin accents, so "café" is "cafe". Also drops the invisible joiners and emoji selectors a
 *  keyboard adds. Other scripts' vowel signs are outside these ranges and stay. */
export const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f\u200c\u200d\ufe00-\ufe0f]/g, "");

/** Words of any script, one space apart. \p{M} keeps the vowel signs some scripts write as marks. */
export const norm = (s: string) => fold(s).replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();
