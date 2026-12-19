"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { SignalForgeLogo } from "../signalforge-logo";

type Sample = {
  deployment: { version: string; deployedAt: string };
  incident: { fingerprint: string; title: string };
  groups: number;
  evidence: { id: string; occurredAt: string; content: string }[];
  hypothesis: {
    claim: string;
    supportingEvidenceIds: string[];
    confidence: string;
  };
};
type Check = { status: number; code: string; passed: boolean };
const steps = [
  "Trigger failure",
  "Investigate",
  "Test broken configuration",
  "Check corrected configuration",
  "Start again",
];
const headings = [
  "Ready for a deployment",
  "Checkout is failing",
  "Check the database settings",
  "Failure reproduced",
  "Recovery verified",
];
const time = (iso: string) => iso.slice(11, 19);

export default function DemoPage() {
  const [sample, setSample] = useState<Sample | null>(null);
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [checks, setChecks] = useState<Check[]>([]);
  const active = useRef<AbortController | null>(null);
  function reset() {
    active.current?.abort();
    active.current = null;
    setSample(null);
    setChecks([]);
    setStep(0);
    setError("");
    setBusy(false);
  }
  useEffect(() => {
    if (!sample) return;
    const expiry = window.setTimeout(reset, 15 * 60 * 1000);
    return () => {
      window.clearTimeout(expiry);
      active.current?.abort();
    };
  }, [sample]);
  async function advance() {
    if (step === 4) {
      reset();
      return;
    }
    if (step === 1) {
      setStep(2);
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setError("");
    const deadline = window.setTimeout(() => controller.abort(), 10000);
    try {
      const response = await fetch(
        step === 0
          ? "/v1/demo"
          : "/v1/demo/check/" +
              (step === 2 ? "known-failure" : "recovery-check"),
        {
          method: step === 0 ? "GET" : "POST",
          credentials: "omit",
          signal: controller.signal,
          cache: "no-store",
        },
      );
      if (response.status === 429)
        throw new Error("Demo limit reached. Try again in one minute.");
      if (!response.ok)
        throw new Error("The demo service is unavailable. Try again.");
      const { data } = await response.json();
      if (active.current !== controller) return;
      if (step === 0) setSample(data);
      else {
        if (data.passed !== (step === 3))
          throw new Error(
            "Unexpected check result. Reset the demo to try again.",
          );
        setChecks((old) => [...old, data]);
      }
      setStep(step + 1);
    } catch (cause) {
      if (active.current === controller)
        setError(
          controller.signal.aborted
            ? "The check timed out. Try again."
            : cause instanceof Error
              ? cause.message
              : "Try again.",
        );
    } finally {
      window.clearTimeout(deadline);
      if (active.current === controller) {
        setBusy(false);
        active.current = null;
      }
    }
  }
  return (
    <main className="workspace px-4 py-6 sm:px-8">
      <div className="mx-auto max-w-5xl">
        <nav
          className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-5"
          aria-label="Demo navigation"
        >
          <Link href="/" aria-label="SignalForge home">
            <SignalForgeLogo markClassName="auth-brand-mark" />
          </Link>
          <Link className="text-sm text-accent" href="/app">
            Open workspace →
          </Link>
        </nav>
        <div className="mb-8 mt-10 flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="font-mono text-xs uppercase tracking-widest text-accent">
              Synthetic demo · Staging
            </p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
              Checkout incident
            </h1>
          </div>
          <button
            className="button-secondary"
            disabled={!step && !busy}
            onClick={reset}
          >
            Reset demo
          </button>
        </div>
        <div className="grid items-start gap-5 md:grid-cols-[1.1fr_1fr]">
          <section className="panel min-w-0 p-5 sm:p-7">
            <div className="flex items-center justify-between gap-2 font-mono text-xs text-muted">
              <span>checkout-api</span>
              <span>
                {step === 4 ? "RECOVERED" : step ? "HTTP 503" : "READY"}
              </span>
            </div>
            <div
              aria-hidden="true"
              className="my-6 flex h-16 items-end gap-1 border-b border-line"
            >
              {Array.from({ length: 36 }, (_, i) => {
                const spike =
                  step > 0 && i >= 15 && i < 30 && (i - 15) % 5 === 0;
                return (
                  <span
                    key={i}
                    className={
                      "flex-1 rounded-t-sm " +
                      (spike
                        ? "bg-orange-400"
                        : step === 4 && i >= 30
                          ? "bg-emerald-400"
                          : "bg-slate-600")
                    }
                    style={{ height: spike ? "90%" : "7%" }}
                  />
                );
              })}
            </div>
            <h2 className="text-lg font-semibold">Event timeline</h2>
            <p className="mt-1 text-xs text-muted">
              {sample
                ? sample.evidence.length +
                  " errors · " +
                  sample.groups +
                  " incident · UTC"
                : "Deploy the sample service to see the first signal."}
            </p>
            {sample && (
              <ol className="mt-6 space-y-5 text-sm">
                <li className="flex gap-4">
                  <time className="font-mono text-xs text-muted">
                    {time(sample.deployment.deployedAt)}
                  </time>
                  <span>{sample.deployment.version} deployed</span>
                </li>
                {sample.evidence.map((e, i) => (
                  <li
                    id={"event-" + e.id}
                    key={e.id}
                    tabIndex={-1}
                    className="flex gap-4 rounded"
                  >
                    <time className="font-mono text-xs text-muted">
                      {time(e.occurredAt)}
                    </time>
                    <div>
                      <span className="text-xs font-medium text-orange-300">
                        E{i + 1} · HTTP 503
                      </span>
                      <p className="mt-1">{e.content}</p>
                    </div>
                  </li>
                ))}
                <li className="border-t border-line pt-4 font-mono text-xs text-muted">
                  Fingerprint {sample.incident.fingerprint.slice(0, 16)}
                </li>
              </ol>
            )}
          </section>
          <section className="panel min-w-0 p-5 sm:p-7">
            <div aria-live="polite">
              <p className="font-mono text-xs text-accent">
                STEP {Math.min(step + 1, 4)} / 4
              </p>
              <h2 className="mt-3 text-2xl font-semibold tracking-tight">
                {headings[step]}
              </h2>
              {step === 0 && (
                <p className="mt-4 text-sm leading-6 text-muted">
                  Release a checkout build with missing database settings.
                  Follow the errors, inspect the evidence and test the
                  correction.
                </p>
              )}
              {step === 1 && (
                <p className="mt-4 text-sm leading-6 text-muted">
                  Three requests failed two minutes after the deployment. All
                  three errors share a fingerprint. The timing alone cannot tell
                  us why.
                </p>
              )}
              {sample && step >= 2 && (
                <>
                  <p className="mt-4 text-xs font-semibold text-sky-300">
                    Simulated AI · {sample.hypothesis.confidence} confidence
                  </p>
                  <p className="mt-2 text-sm leading-6">
                    {sample.hypothesis.claim}
                  </p>
                  <div className="my-4 flex flex-wrap items-center gap-2 text-xs text-muted">
                    Evidence
                    {sample.hypothesis.supportingEvidenceIds.map((id) => (
                      <a
                        className="button-secondary"
                        key={id}
                        href={"#event-" + id}
                      >
                        E{sample.evidence.findIndex((e) => e.id === id) + 1}
                      </a>
                    ))}
                  </div>
                </>
              )}
              {checks.map((c, i) => (
                <div key={i} className="mt-4 border-t border-line pt-4 text-sm">
                  <p
                    className={
                      c.passed ? "text-emerald-300" : "text-orange-300"
                    }
                  >
                    {c.passed ? "Passed" : "Failed"} · Expected 200, received{" "}
                    {c.status}
                  </p>
                  <code className="mt-1 block break-all text-xs text-muted">
                    {c.code}
                  </code>
                </div>
              ))}
              {step === 4 && (
                <p className="mt-4 text-sm leading-6">
                  The checkout settings now pass validation. Use the workspace
                  for a live check against the sample database.
                </p>
              )}
            </div>
            {error && (
              <p role="alert" className="mt-3 text-sm text-rose-300">
                {error}
              </p>
            )}
            <button
              className="button-primary mt-7 w-full"
              onClick={() => void advance()}
              disabled={busy}
            >
              {busy ? "Running…" : steps[step]}
            </button>
          </section>
        </div>
        <p className="mt-6 max-w-3xl text-xs leading-5 text-muted">
          This demo uses synthetic events and the sample checkout configuration
          validator. It makes no database or live AI calls. Your replay stays in
          this tab and resets after 15 minutes or on reload.
        </p>
      </div>
    </main>
  );
}
