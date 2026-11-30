"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { FormAlert } from "@/components/care/timelines/forms/shared/FormAlert";
import { FormInput } from "@/components/care/timelines/forms/shared/FormInput";
import { FormLabel } from "@/components/care/timelines/forms/shared/FormLabel";
import { updateRecoveryPassword, verifyPasswordRecovery } from "@/lib/auth/password-reset";

export default function ResetPasswordPage() {
  const recovery = useRef<Promise<string | null> | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const [status, setStatus] = useState<"checking" | "invalid" | "ready" | "complete">("checking");
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    if (!recovery.current) {
      const code = new URLSearchParams(window.location.search).get("code") ?? "";
      window.history.replaceState(window.history.state, "", window.location.pathname);
      recovery.current = verifyPasswordRecovery(code).catch(() => null);
    }
    void recovery.current.then((verifiedUserId) => {
      if (!active) return;
      setUserId(verifiedUserId);
      setStatus(verifiedUserId ? "ready" : "invalid");
    });
    return () => { active = false; };
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!userId || saving) return;

    const form = new FormData(event.currentTarget);
    const password = String(form.get("password") ?? "");
    if (password !== form.get("confirmPassword")) {
      setMessage("The passwords you entered do not match.");
      return;
    }

    setMessage(null);
    setSaving(true);
    try {
      await updateRecoveryPassword(userId, password);
      setStatus("complete");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Unable to reset your password.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="grid min-h-dvh place-items-center bg-slate-50 p-6 text-slate-950">
      <section className="w-full max-w-md space-y-6 rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-2xl font-semibold">Reset your password</h1>
        {status === "checking" && <p role="status">Checking your reset link…</p>}
        {status === "invalid" && (
          <FormAlert variant="error">
            This link is invalid or has expired. Request a new link and open it in the same browser.
          </FormAlert>
        )}
        {status === "complete" && <FormAlert variant="success">Your password has been reset. Sign in with your new password.</FormAlert>}
        {status === "ready" && (
          <form className="space-y-4" onSubmit={submit}>
            {message && <FormAlert variant="error">{message}</FormAlert>}
            <div className="space-y-2">
              <FormLabel htmlFor="new-password">New password</FormLabel>
              <FormInput id="new-password" name="password" type="password" minLength={8} autoComplete="new-password" required disabled={saving} />
            </div>
            <div className="space-y-2">
              <FormLabel htmlFor="confirm-password">Confirm new password</FormLabel>
              <FormInput id="confirm-password" name="confirmPassword" type="password" minLength={8} autoComplete="new-password" required disabled={saving} />
            </div>
            <button type="submit" disabled={saving} className="w-full rounded-xl bg-teal-700 px-4 py-3 font-semibold text-white disabled:opacity-60">
              {saving ? "Saving…" : "Save new password"}
            </button>
          </form>
        )}
        <Link href="/login" className="inline-block text-sm font-semibold text-teal-700 underline">
          Back to sign in
        </Link>
      </section>
    </main>
  );
}
