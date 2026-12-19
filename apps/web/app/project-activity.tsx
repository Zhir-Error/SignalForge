"use client";

import { useEffect, useState } from "react";

type Activity = {
  hours: { hour: string; events: number; errors: number }[];
  pending: number;
  processing: number;
  failed: number;
  investigations: number;
  failedInvestigations: number;
  simulated: number;
  checks: number;
  passed: number;
  failedChecks: number;
  runnerErrors: number;
  asOf: string;
  queryMs: number;
};

function label(hour: string) {
  return new Date(hour).toISOString().slice(11, 16);
}

export function ProjectActivity({
  projectId,
  organizationId,
}: {
  projectId: string;
  organizationId: string;
}) {
  const [snapshot, setSnapshot] = useState<Activity | null>(null);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function load() {
      try {
        const response = await fetch(
          "/v1/projects/" + projectId + "/activity",
          {
            headers: { "x-organization-id": organizationId },
            cache: "no-store",
            signal: controller.signal,
          },
        );
        if (!response.ok) throw new Error();
        const { data } = await response.json();
        if (!controller.signal.aborted) {
          setSnapshot(data);
          setError("");
        }
      } catch {
        if (!controller.signal.aborted) {
          setSnapshot(null);
          setError(
            "Project activity could not be loaded. Check your access or try again.",
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          timer = window.setTimeout(load, 30000);
        }
      }
    }
    void load();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [projectId, organizationId, refresh]);
  const hours = snapshot?.hours ?? [];
  const maximum = Math.max(1, ...hours.map((h) => h.events));
  const total = hours.reduce((sum, h) => sum + h.events, 0);
  const errors = hours.reduce((sum, h) => sum + h.errors, 0);
  return (
    <section
      aria-label="Project activity"
      className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(280px,1fr)]"
    >
      <article className="panel min-w-0 p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold">Telemetry by hour</h2>
            <p className="mt-1 text-xs text-muted">
              Last 24 hourly intervals · UTC · Current hour in progress
            </p>
          </div>
          <button
            className="button-secondary"
            disabled={loading}
            onClick={() => {
              setLoading(true);
              setRefresh((value) => value + 1);
            }}
          >
            Refresh activity
          </button>
        </div>
        {loading && !snapshot && (
          <p role="status" className="mt-6 text-sm text-muted">
            Loading activity…
          </p>
        )}
        {error && (
          <p role="alert" className="mt-6 text-sm text-rose-300">
            {error}
          </p>
        )}
        {snapshot && (
          <>
            <div className="mt-7 flex flex-wrap gap-6 text-sm">
              <span>
                <strong className="mr-2 font-mono text-2xl">
                  {total.toLocaleString()}
                </strong>
                events
              </span>
              <span className="text-orange-300">
                <strong className="mr-2 font-mono text-2xl">
                  {errors.toLocaleString()}
                </strong>
                errors
              </span>
            </div>
            <div
              aria-hidden="true"
              className="mt-6 flex h-44 items-end gap-1 border-y border-line sm:gap-2"
            >
              {hours.map((h) => (
                <div
                  className="relative flex h-full min-w-0 flex-1 items-end bg-slate-800/40"
                  key={h.hour}
                  title={
                    label(h.hour) +
                    " UTC · " +
                    h.events +
                    " events · " +
                    h.errors +
                    " errors"
                  }
                >
                  <div
                    className="w-full rounded-t-sm bg-sky-400/80"
                    style={{ height: (100 * h.events) / maximum + "%" }}
                  />
                  <div
                    className="absolute bottom-0 w-full rounded-t-sm bg-orange-400"
                    style={{ height: (100 * h.errors) / maximum + "%" }}
                  />
                </div>
              ))}
            </div>
            <div
              aria-hidden="true"
              className="mt-2 flex justify-between font-mono text-xs text-muted"
            >
              {hours
                .filter((_, i) => i % 6 === 0 || i === 23)
                .map((h) => (
                  <span key={h.hour}>{label(h.hour)}</span>
                ))}
            </div>
            {total === 0 && (
              <p className="mt-4 text-sm text-muted">
                No telemetry in this period. Trigger a synthetic failure or send
                an event to get started.
              </p>
            )}
            <details className="mt-6 text-sm">
              <summary className="cursor-pointer text-accent">
                Hourly counts
              </summary>
              <table className="mt-3 w-full text-right text-xs tabular-nums">
                <caption className="sr-only">
                  Project telemetry and errors for each hour, UTC
                </caption>
                <thead>
                  <tr>
                    <th className="text-left" scope="col">
                      UTC
                    </th>
                    <th scope="col">Events</th>
                    <th scope="col">Errors</th>
                  </tr>
                </thead>
                <tbody>
                  {hours.map((h) => (
                    <tr key={h.hour} className="border-t border-line">
                      <th scope="row" className="py-2 text-left font-normal">
                        {new Date(h.hour)
                          .toISOString()
                          .slice(5, 16)
                          .replace("T", " ")}
                      </th>
                      <td>{h.events}</td>
                      <td>{h.errors}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </>
        )}
      </article>
      {snapshot && (
        <aside className="panel space-y-6 p-5 sm:p-7">
          <div>
            <h2 className="font-semibold">Background jobs</h2>
            <p className="mt-1 text-xs text-muted">
              Current queue · {snapshot.pending} waiting · {snapshot.processing}{" "}
              running · {snapshot.failed} failed
            </p>
          </div>
          <div className="border-t border-line pt-5">
            <h3 className="font-semibold">Investigations · 24h</h3>
            <p className="mt-2 text-sm text-muted">
              {snapshot.investigations} requested · {snapshot.simulated}{" "}
              simulated · {snapshot.failedInvestigations} failed
            </p>
          </div>
          <div className="border-t border-line pt-5">
            <h3 className="font-semibold">Verification · 24h</h3>
            <p className="mt-2 text-sm text-muted">
              {snapshot.checks} requested · {snapshot.passed} passed
            </p>
            <p className="mt-1 text-sm text-muted">
              {snapshot.failedChecks} failed checks · {snapshot.runnerErrors}{" "}
              runner errors or timeouts
            </p>
          </div>
          <p className="border-t border-line pt-4 text-xs text-muted">
            Updated at {label(snapshot.asOf)} UTC · Database query took{" "}
            {snapshot.queryMs} ms. Refreshes every 30 seconds.
          </p>
        </aside>
      )}
    </section>
  );
}
