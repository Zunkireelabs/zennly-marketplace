"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { auth } from "@/lib/auth";
import { useAuth } from "@/lib/auth/auth-provider";
import { maskTarget, normalizeEmail } from "@/lib/auth/normalize";
import { fieldClass } from "@/components/ui/field";

const FIELD = fieldClass();
const CODE_FIELD = fieldClass({ code: true });

const PRIMARY =
  "h-11 rounded-[var(--radius-md)] bg-primary px-5 text-sm font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary-hover disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

const SECONDARY =
  "h-11 rounded-[var(--radius-md)] border border-border px-5 text-sm font-semibold transition-colors duration-150 hover:border-foreground/40 disabled:cursor-not-allowed disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

const QUIET_LINK =
  "min-h-11 self-start text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground disabled:cursor-not-allowed disabled:no-underline disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";

const RESEND_SECONDS = 60;
const WRONG_CODE = "That code didn't work. Check it and try again.";

type Leg = "current" | "new";

/**
 * Changing the sign-in email. Two codes, one to each address, because these customers have no
 * password — there is nothing to re-authenticate with, so a code to the address already on file is
 * what stands in for it. ("Secure email change" is ON for this project; the server routes assume
 * it.)
 *
 * ## One box, either code, in either order (ZMKT-77)
 *
 * Supabase sends both codes at once and the two emails look identical, so asking "which code is
 * this?" set customers up to fail. There is one box; the verify route tries the code against both
 * addresses and says which one it matched (`confirmed`). Both addresses are shown in full so the
 * customer can tell the inboxes apart.
 *
 * ## What cannot be known
 *
 * GoTrue exposes no per-leg progress: `auth.users.new_email` says a change is pending, but NOT
 * which code is already spent. So `confirmed` is local state that resets on reload. That is
 * harmless: either remaining code still works, because the server tries both.
 *
 * Resend re-requests the change: two fresh codes that replace the old pair, so progress resets.
 */
export function EmailChangeDialog() {
  const { user } = useAuth();
  const pending = user?.pendingEmail;

  const [open, setOpen] = useState(false);
  // Re-entering the address while a change is already pending ("Use a different address").
  const [editing, setEditing] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState<Leg | null>(null);
  // shortcut: starts at 60s on every mount (we don't know when codes were sent before a reload); fine, resend is rate-limited server-side anyway.
  const [resendIn, setResendIn] = useState(RESEND_SECONDS);

  useEffect(() => {
    if (!pending || resendIn <= 0) return;
    const t = setTimeout(() => setResendIn((n) => n - 1), 1000);
    return () => clearTimeout(t);
  }, [pending, resendIn]);

  const currentMasked = user?.email ? maskTarget("email", user.email) : "your current address";

  async function request(address: string, { resend = false } = {}) {
    const normalized = normalizeEmail(address);
    if (!normalized) {
      setError("Enter a valid email address.");
      return false;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/account/email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: normalized }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setError(json?.error?.message ?? "We couldn't start that change. Try again.");
        return false;
      }
      setConfirmed(null);
      setResendIn(RESEND_SECONDS);
      setEditing(false);
      await auth.refresh();
      toast.success(resend ? "New codes sent — check both inboxes" : "Codes sent — check both inboxes");
      return true;
    } catch {
      setError("We couldn't start that change. Try again.");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function verify(code: string) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/account/email/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.ok) {
        setError(json?.error?.message ?? WRONG_CODE);
        return;
      }

      if (!json.data?.complete) {
        setConfirmed(json.data?.confirmed === "new" ? "new" : "current");
        return;
      }

      await auth.refresh();
      setOpen(false);
      setConfirmed(null);
      setNewEmail("");
      toast.success("Email changed. You've been signed out on your other devices.");
    } catch {
      setError(WRONG_CODE);
    } finally {
      setBusy(false);
    }
  }

  // ---- Not started: the entry point on the Settings page ----
  if (!pending && !open) {
    return (
      <button type="button" onClick={() => setOpen(true)} className={`${SECONDARY} mt-4`}>
        Change email
      </button>
    );
  }

  // ---- Entering the new address ----
  if (!pending || editing) {
    return (
      <form
        className="mt-4 flex flex-col gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void request(newEmail);
        }}
      >
        <label htmlFor="new-email" className="text-sm font-medium text-foreground">
          New email address
        </label>
        <input
          id="new-email"
          type="email"
          autoComplete="email"
          autoFocus
          value={newEmail}
          onChange={(e) => setNewEmail(e.target.value)}
          className={`${FIELD} w-full max-w-sm`}
        />
        <p className="text-sm text-muted-foreground">
          We&rsquo;ll send a code to {currentMasked} and one to the new address. You&rsquo;ll need
          both — that&rsquo;s what stops someone else moving your account.
        </p>
        {error && <p className="text-sm text-error">{error}</p>}
        <div className="flex flex-wrap gap-3">
          <button type="submit" disabled={busy || !newEmail.trim()} className={PRIMARY}>
            {busy ? "Sending…" : "Send codes"}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setOpen(false);
              setEditing(false);
              setError(null);
            }}
            className={SECONDARY}
          >
            Cancel
          </button>
        </div>
      </form>
    );
  }

  // ---- One box: either code, then the other ----
  const current = user?.email ?? "";
  const doneAddress = confirmed === "current" ? current : confirmed === "new" ? pending : null;

  return (
    <div className="mt-4 flex flex-col gap-4">
      <div className="rounded-[var(--radius-md)] border border-border bg-muted/60 px-4 py-3 text-sm">
        <p className="text-muted-foreground">We&rsquo;ve sent a code to each of these addresses:</p>
        <dl className="mt-2 grid gap-1.5">
          <div>
            <dt className="text-xs text-muted-foreground">Current</dt>
            <dd className="break-words font-medium text-foreground">{current}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">New</dt>
            <dd className="break-words font-medium text-foreground">{pending}</dd>
          </div>
        </dl>
        <p className="mt-2 text-muted-foreground">Your email hasn&rsquo;t changed yet.</p>
      </div>

      <div className="flex flex-col gap-1" aria-live="polite">
        <p className="text-sm font-medium text-foreground">{confirmed ? "1 of 2" : "0 of 2"} codes entered</p>
        {doneAddress && (
          <>
            <p className="break-words text-sm text-success">✓ Done: code for {doneAddress}</p>
            <p className="text-sm text-muted-foreground">Now enter the code from the other email.</p>
          </>
        )}
      </div>

      <CodeInput
        key={confirmed ?? "none"}
        id="email-change-code"
        label={confirmed ? "Enter the other code" : "Enter one of the codes"}
        busy={busy}
        error={error}
        onSubmit={(code) => void verify(code)}
      />

      <div className="flex flex-col">
        <button
          type="button"
          disabled={busy || resendIn > 0}
          onClick={() => void request(pending, { resend: true })}
          className={QUIET_LINK}
        >
          {resendIn > 0 ? `Resend codes in ${resendIn}s` : "Resend codes"}
        </button>
        <p className="text-xs text-muted-foreground">New codes replace the old ones.</p>
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setEditing(true);
          setNewEmail("");
          setError(null);
        }}
        className={QUIET_LINK}
      >
        Use a different address
      </button>
    </div>
  );
}

function CodeInput({
  id,
  label,
  busy,
  error,
  onSubmit,
}: {
  id: string;
  label: string;
  busy: boolean;
  error: string | null;
  onSubmit: (code: string) => void;
}) {
  const [code, setCode] = useState("");

  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit(code);
      }}
    >
      <label htmlFor={id} className="text-sm font-medium text-foreground">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          pattern="[0-9]*"
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${id}-error` : undefined}
          className={`${CODE_FIELD} w-[13rem]`}
        />
        <button type="submit" disabled={busy || code.length !== 6} className={PRIMARY}>
          {busy ? "Checking…" : "Verify"}
        </button>
      </div>
      {error && (
        <p id={`${id}-error`} className="text-sm text-error">
          {error}
        </p>
      )}
    </form>
  );
}
