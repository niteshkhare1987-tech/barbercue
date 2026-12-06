"use client";

import Link from "next/link";
import { useState } from "react";
import {
  AUTH_PATHS,
  ownerActivationCompleteSchema,
  ownerActivationRequestSchema,
} from "@barbercue/shared";
import { ApiError, apiFetch } from "../../../../lib/api";
import { AuthCard } from "../../../../components/auth/AuthCard";
import authStyles from "../../../../components/auth/customer-auth.module.css";

/**
 * An owner whose salon was onboarded by a FastQue employee activates here with the 6-digit code
 * sent by SMS when the salon was approved (or a fresh one requested below) and their own password.
 * The emailed set-up link (/reset-password?intent=invite) keeps working as the other way in.
 */
export default function OwnerActivatePage() {
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<"code" | "activate" | null>(null);
  const [done, setDone] = useState<{ hasEmail: boolean } | null>(null);

  async function requestCode() {
    setError(null);
    setNotice(null);
    const parsed = ownerActivationRequestSchema.safeParse({ phone });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Enter your mobile number.");
      return;
    }
    setBusy("code");
    try {
      await apiFetch(`auth/${AUTH_PATHS.ownerActivationRequest}`, { method: "POST", body: JSON.stringify(parsed.data) });
      setNotice("If this number belongs to an approved FastQue shop that isn't activated yet, a new code is on its way. It's valid for 10 minutes.");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not send a code. Try again in a moment.");
    } finally {
      setBusy(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const parsed = ownerActivationCompleteSchema.safeParse({ phone, code: code.trim(), newPassword, confirmPassword });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check the details and try again.");
      return;
    }
    setBusy("activate");
    try {
      const result = await apiFetch<{ success: true; hasEmail: boolean }>(`auth/${AUTH_PATHS.ownerActivationComplete}`, {
        method: "POST",
        body: JSON.stringify(parsed.data),
      });
      setDone({ hasEmail: result.hasEmail });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not activate your account. Try again.");
    } finally {
      setBusy(null);
    }
  }

  if (done) {
    return (
      <AuthCard audience="owner" title="Your shop account is active" showAudienceLinks={false}>
        <p className={authStyles.successMessage} role="status">
          Your mobile number is verified and your password is set.
          {done.hasEmail
            ? " Sign in with your email and this password, or with an SMS code to your mobile."
            : " Sign in with an SMS code to your mobile number."}
        </p>
        <Link className={authStyles.primaryButton} href="/owner/login" style={{ display: "block", textAlign: "center", marginTop: 16 }}>
          Go to owner sign in
        </Link>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      audience="owner"
      title="Activate your shop account"
      subtitle="Your salon was approved on FastQue. Enter your mobile number, the 6-digit code we sent by SMS, and choose your own password."
      showAudienceLinks={false}
    >
      <form onSubmit={handleSubmit} className={authStyles.form}>
        {error && <p className={authStyles.errorMessage} role="alert">{error}</p>}
        {notice && <p className={authStyles.successMessage} role="status">{notice}</p>}
        <div className={authStyles.field}>
          <label htmlFor="activate-phone">Mobile number</label>
          <input
            id="activate-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder="10-digit mobile number"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            className={authStyles.input}
            autoFocus
          />
        </div>
        <div className={authStyles.field}>
          <label htmlFor="activate-code">SMS code</label>
          <input
            id="activate-code"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={6}
            placeholder="6-digit code"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
            className={authStyles.input}
          />
        </div>
        <button type="button" className={authStyles.secondaryButton} disabled={busy !== null} onClick={() => void requestCode()}>
          {busy === "code" ? "Sending…" : "Didn't get it? Send a new code"}
        </button>
        <div className={authStyles.field}>
          <label htmlFor="activate-password">New password</label>
          <input
            id="activate-password"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            placeholder="Choose a password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className={authStyles.input}
          />
        </div>
        <div className={authStyles.field}>
          <label htmlFor="activate-confirm">Confirm new password</label>
          <input
            id="activate-confirm"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            placeholder="Repeat your password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className={authStyles.input}
          />
        </div>
        <label className={authStyles.passwordToggle}>
          <input type="checkbox" checked={showPassword} onChange={(event) => setShowPassword(event.target.checked)} />
          Show passwords
        </label>
        <p className={authStyles.contextLine}>Use 8–72 characters. FastQue never sends or asks for your password by phone.</p>
        <button type="submit" className={authStyles.primaryButton} disabled={busy !== null}>
          {busy === "activate" ? "Activating…" : "Activate account"}
        </button>
      </form>
      <p style={{ margin: "18px 0 0", textAlign: "center" }}>
        Already activated? <Link href="/owner/login">Sign in</Link>
      </p>
    </AuthCard>
  );
}
