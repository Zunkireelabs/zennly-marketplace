"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/lib/auth/auth-provider";
import { buildPhone, normalizeName, PHONE_ERROR, countryByCode, splitPhone } from "@/lib/auth/normalize";
import { editPhoneDraft } from "@/lib/booking/phone-draft";
import { CountrySelect } from "@/components/auth/country-select";
import { fieldClass } from "@/components/ui/field";
import { clearResume, slotStillOffered } from "@/lib/booking/booking-resume";
import { earliestMissingStep } from "@/lib/booking/booking-route";
import { timeToMinutes } from "@/lib/booking/engine-availability";
import { changeOrCancelText, unknownOutcomeMessage } from "@/lib/booking/engine-errors";
import type { ForWhom } from "@/lib/booking/start-booking";
import { LockIcon } from "@/components/provider/icons";
import { dateLabel, Field } from "@/components/provider/booking-drawer";
import { Notice, StepHeader, SummaryPanel } from "./ui";
import { useBookFlow } from "./flow";

const FORM_ID = "booking-confirm-form";
const PHONE_FIELD = fieldClass();

/** ④ Confirm. A logged-out customer logs in first (their choices are in the URL, so nothing is lost). */
export function ConfirmStep() {
  const { provider, engine, params, service, days, studioPhone, submitting, confirmError, outcomeUnknown, locked, booked, submit, rememberForLogin, go, staff, recovery, chooseNearTime } =
    useBookFlow();
  const { user, ready, openLogin } = useAuth();
  const [guest, setGuest] = useState<{ name?: string; phone?: string; country?: string; notes: string }>({ notes: "" });
  const [forWhom, setForWhom] = useState<ForWhom>({ kind: "me" });
  const [errors, setErrors] = useState<{ name?: string; phone?: string; attendee?: string }>({});
  const name = guest.name ?? user?.name ?? "";
  // The saved profile phone/country pre-fill the picker and the box; whatever the customer types wins.
  const saved = splitPhone(user?.phone, user?.country);
  const phone = guest.phone ?? saved.national;
  const country = countryByCode(guest.country) ?? saved.country;
  const needsLogin = ready && !user;
  const branch = engine.selectedBranch;

  // Choices missing from the URL: back to the step that lacks one.
  useEffect(() => {
    if (!engine.branchesLoaded || locked || booked) return;
    const missing = earliestMissingStep(params, staff.stepShown);
    if (missing !== "confirm") return go(missing, params, "replace");
    // A professional no longer able to do this service: choose again (once the list is known).
    if (staff.redirect) go(staff.redirect, { branch: params.branch, service: params.service }, "replace");
  }, [engine.branchesLoaded, params, go, locked, booked, staff.stepShown, staff.redirect]);

  // Back from a login that left the page (Google): the saved choices have done their job.
  useEffect(() => {
    if (user) clearResume();
  }, [user]);

  // The time must still be on offer (someone may have taken it, or we came back from a login).
  // If not, say so on the time step rather than letting the booking fail at the end.
  useEffect(() => {
    // While the nearest free times are being offered after a refusal, the refused time is expected to be gone.
    if (!days || !params.date || !params.time || !branch || !service || locked || booked || submitting || recovery) return;
    const day = days.find((d) => d.date === params.date);
    const daySlots = day && !day.isClosed ? day.slots.map((s) => ({ minutes: timeToMinutes(s.time24), available: s.isAvailable })) : null;
    if (!slotStillOffered(daySlots, timeToMinutes(params.time))) {
      go("time", { branch: branch.id, service: service.id, staff: params.staff, date: params.date, notice: "gone" }, "replace");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  const slot = days?.find((d) => d.date === params.date)?.slots.find((s) => params.time && timeToMinutes(s.time24) === timeToMinutes(params.time));
  const when = params.date && slot ? `${dateLabel(params.date)} · ${slot.time12}` : null;

  const onSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) {
      rememberForLogin();
      openLogin("booking");
      return;
    }
    const next: typeof errors = {};
    if (!normalizeName(name)) next.name = "Enter your name.";
    if (!phone.trim()) next.phone = "Enter a phone number.";
    else {
      const built = buildPhone(country, phone);
      if (!built.ok) next.phone = PHONE_ERROR[built.reason];
    }
    if (forWhom.kind === "other" && !normalizeName(forWhom.name)) next.attendee = "Enter the guest's name.";
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    await submit({ name, phone, country: country.code, notes: guest.notes }, forWhom.kind === "other" ? forWhom.name.trim() : null);
  };

  const label = submitting ? "Booking…" : needsLogin ? "Log in to book" : "Confirm booking";
  const actionDisabled = submitting || outcomeUnknown || !ready;

  return (
    <div className="flex flex-col gap-8">
      <StepHeader step="confirm" />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        <form id={FORM_ID} onSubmit={onSubmit} noValidate className="flex min-w-0 flex-col gap-6 pb-24 lg:pb-0">
          <h2 className="text-2xl font-semibold">Confirm your booking</h2>

          {needsLogin && (
            <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-border p-4 text-sm">
              <p className="font-semibold">Log in to confirm your booking</p>
              <p className="text-muted-foreground">
                We book with your account&apos;s email and phone so the studio can reach you. Your choices are kept.
              </p>
            </div>
          )}

          {!needsLogin && (
            <>
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">Booking for</legend>
                <div className="grid grid-cols-2 rounded-[var(--radius-md)] bg-muted p-1 text-sm font-medium">
                  {(["me", "other"] as const).map((kind) => (
                    <button
                      key={kind}
                      type="button"
                      disabled={locked}
                      aria-pressed={forWhom.kind === kind}
                      onClick={() => {
                        setForWhom(kind === "me" ? { kind: "me" } : { kind: "other", name: "" });
                        setErrors((e) => ({ ...e, attendee: undefined }));
                      }}
                      className={`h-10 rounded-[var(--radius-sm)] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent ${
                        forWhom.kind === kind ? "bg-card text-foreground shadow-[var(--shadow-low)]" : "text-muted-foreground hover:text-foreground"
                      }`}
                    >
                      {kind === "me" ? "Me" : "Someone else"}
                    </button>
                  ))}
                </div>
                {forWhom.kind === "other" && (
                  <>
                    <Field
                      id="attendee-name"
                      label="Guest's full name"
                      value={forWhom.name}
                      error={errors.attendee}
                      autoComplete="off"
                      onChange={(v) => setForWhom({ kind: "other", name: v })}
                    />
                    <p className="text-xs text-muted-foreground">You stay the booker and get the confirmation.</p>
                  </>
                )}
              </fieldset>

              <div className="flex flex-col gap-4">
                <Field
                  id="guest-name"
                  label={forWhom.kind === "other" ? "Your full name" : "Full name"}
                  value={name}
                  error={errors.name}
                  autoComplete="name"
                  onChange={(v) => setGuest((g) => ({ ...g, name: v }))}
                />
                {user?.email && (
                  <div className="flex flex-col gap-1.5">
                    <span id="guest-email-label" className="text-sm font-medium">
                      {forWhom.kind === "other" ? "Your account email" : "Account email"}
                    </span>
                    {/* Not an input: it can't be edited or focused as a text box. */}
                    <p
                      aria-labelledby="guest-email-label"
                      className="flex h-11 items-center justify-between gap-3 rounded-[var(--radius-sm)] border border-border bg-muted px-3 text-sm text-muted-foreground"
                    >
                      <span className="min-w-0 truncate">{user.email}</span>
                      <LockIcon aria-hidden="true" width={16} height={16} className="shrink-0" />
                    </p>
                  </div>
                )}
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="guest-phone" className="text-sm font-medium">
                    Phone number
                  </label>
                  <div className="flex gap-2">
                    <CountrySelect
                      value={country.code}
                      onChange={(code) => {
                        setGuest((g) => editPhoneDraft(g, { phone, country: country.code }, { country: code }));
                        setErrors((e) => ({ ...e, phone: undefined }));
                      }}
                      fieldClass={PHONE_FIELD}
                    />
                    <input
                      id="guest-phone"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      maxLength={32}
                      value={phone}
                      placeholder={country.dial === "+977" ? "98XXXXXXXX" : "Phone number"}
                      aria-invalid={Boolean(errors.phone)}
                      aria-describedby={errors.phone ? "guest-phone-error" : undefined}
                      onChange={(e) => {
                        const typed = e.target.value;
                        setGuest((g) => editPhoneDraft(g, { phone, country: country.code }, { phone: typed }));
                      }}
                      className={`${PHONE_FIELD} min-w-0 flex-1 ${errors.phone ? "border-error" : ""}`}
                    />
                  </div>
                  {errors.phone && (
                    <p id="guest-phone-error" className="text-xs text-error">
                      {errors.phone}
                    </p>
                  )}
                </div>
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="guest-notes" className="text-sm font-medium">
                    Notes for the studio <span className="font-normal text-muted-foreground">(optional)</span>
                  </label>
                  <textarea
                    id="guest-notes"
                    rows={3}
                    value={guest.notes}
                    onChange={(e) => setGuest((g) => ({ ...g, notes: e.target.value }))}
                    className="rounded-[var(--radius-sm)] border border-border bg-card px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                  />
                </div>
              </div>
            </>
          )}

          <Notice>You pay at the studio. {changeOrCancelText(studioPhone)}</Notice>
          {outcomeUnknown && <Notice tone="error" role="alert">{unknownOutcomeMessage(branch?.name ?? provider.name, studioPhone)}</Notice>}
          {confirmError && !outcomeUnknown && <Notice tone="error" role="alert">{confirmError}</Notice>}
          {recovery && !outcomeUnknown && (
            <div className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-border p-4">
              <p className="text-sm font-semibold">
                {recovery.loading ? "Looking for the nearest free times…" : recovery.times.length > 0 ? "Nearest free times" : "No other free times nearby."}
              </p>
              {recovery.times.length > 0 && (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {recovery.times.map((t) => (
                    <button
                      key={`${t.date}-${t.time24}`}
                      type="button"
                      onClick={() => chooseNearTime(t)}
                      className="rounded-[var(--radius-sm)] border border-border bg-card px-3 py-2.5 text-left text-sm transition-colors duration-150 hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                    >
                      <span className="block font-semibold tabular-nums">{t.time12}</span>
                      <span className="block text-xs text-muted-foreground">{dateLabel(t.date)}</span>
                    </button>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={() => service && branch && go("time", { branch: branch.id, service: service.id, staff: params.staff, date: params.date }, "replace")}
                className="self-start text-sm font-semibold text-primary underline-offset-4 hover:underline focus-visible:outline-none focus-visible:underline"
              >
                Pick another time
              </button>
            </div>
          )}
        </form>
        <SummaryPanel
          when={when}
          form={FORM_ID}
          actionLabel={label}
          disabled={actionDisabled}
        />
      </div>
    </div>
  );
}
