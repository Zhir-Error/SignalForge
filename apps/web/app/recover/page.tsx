"use client";

import { useEffect, useState, type FormEvent } from "react";
import { SignalForgeLogo } from "../signalforge-logo";

export default function Recovery() {
  const [token, setToken] = useState("");
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const value = new URLSearchParams(window.location.hash.slice(1)).get(
      "token",
    );
    if (value) {
      setToken(value);
      window.history.replaceState(null, "", "/recover");
    }
    setReady(true);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setError("");
    if (token && form.get("password") !== form.get("confirm")) {
      setError("The passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const result = await fetch(
        "/api/auth/" + (token ? "reset-password" : "request-password-reset"),
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(
            token
              ? { token, newPassword: form.get("password") }
              : { email: form.get("email") },
          ),
        },
      );
      if (!result.ok) {
        setError(
          result.status === 429
            ? "Too many requests. Try again later."
            : token
              ? "This link is invalid or expired. Request a new link."
              : "Password recovery is unavailable. Contact your administrator.",
        );
        return;
      }
      setNotice(
        token
          ? "Password changed. Sign in again on each device."
          : "If an account matches, you will receive a reset link. It expires in 30 minutes.",
      );
      setToken("");
    } catch {
      setError(
        "Could not reach SignalForge. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="workspace grid place-items-center px-5 py-10">
      <section className="panel w-full max-w-md p-7">
        <SignalForgeLogo markClassName="auth-brand-mark" />
        <h1 className="mt-8 text-2xl font-semibold">
          {notice
            ? "Account recovery"
            : token
              ? "Choose a new password"
              : "Reset your password"}
        </h1>
        {error && (
          <p role="alert" className="mt-4 text-sm text-rose-300">
            {error}
          </p>
        )}
        {notice ? (
          <p role="status" className="mt-4 text-sm text-muted">
            {notice}
          </p>
        ) : (
          ready && (
            <form onSubmit={submit} className="mt-5 space-y-4 text-sm">
              {token ? (
                <>
                  <label className="block">
                    New password (12 to 128 characters)
                    <input
                      className="field mt-2"
                      type="password"
                      name="password"
                      autoComplete="new-password"
                      required
                      minLength={12}
                      maxLength={128}
                    />
                  </label>
                  <label className="block">
                    Confirm password
                    <input
                      className="field mt-2"
                      type="password"
                      name="confirm"
                      autoComplete="new-password"
                      required
                      minLength={12}
                      maxLength={128}
                    />
                  </label>
                </>
              ) : (
                <label className="block">
                  Account email
                  <input
                    className="field mt-2"
                    type="email"
                    name="email"
                    autoComplete="email"
                    required
                  />
                </label>
              )}
              <button disabled={busy} className="button-primary w-full">
                {busy
                  ? "Please wait…"
                  : token
                    ? "Update password"
                    : "Send reset link"}
              </button>
            </form>
          )
        )}
        <div className="mt-6 flex flex-wrap justify-between gap-3 text-sm text-accent">
          <a href="/app">Back to sign in</a>
          {token && <a href="/recover">Request a new link</a>}
        </div>
      </section>
    </main>
  );
}
