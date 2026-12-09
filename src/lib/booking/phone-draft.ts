/**
 * The confirm step's phone box and country picker are one answer. The saved profile pre-fills both, but
 * the profile can change underneath the form (auth.refresh() after a booking), so the moment the
 * customer edits EITHER one, both are pinned to what they were looking at. Otherwise a number typed
 * under one country could be submitted with another.
 */
export type PhoneDraft = { phone?: string; country?: string };

/** `seen` is what the form is showing right now (draft value, or the profile's when untouched). */
export function editPhoneDraft<T extends PhoneDraft>(draft: T, seen: { phone: string; country: string }, edit: PhoneDraft): T {
  return { ...draft, phone: draft.phone ?? seen.phone, country: draft.country ?? seen.country, ...edit };
}
