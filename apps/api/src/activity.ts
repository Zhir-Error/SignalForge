import { sql } from "drizzle-orm";
import type { DatabaseHandle, MemberContext } from "./security.js";

// Keep the time series small even on quiet projects. Every subquery is tenant and project scoped.
export async function projectActivity(
  database: DatabaseHandle,
  member: MemberContext,
  projectId: string,
) {
  const org = member.organizationId;
  const started = performance.now();
  const result = await database.withTenant(
    member.actor.userId,
    org,
    async (tx) => {
      const buckets = await tx.execute<{
        hour: Date;
        events: number;
        errors: number;
      }>(sql`
      WITH hours AS (
        SELECT generate_series(date_trunc('hour',now()) - interval '23 hours',date_trunc('hour',now()),interval '1 hour') AS hour
      ), counts AS (
        SELECT date_trunc('hour',occurred_at) AS hour, count(*)::int AS events,
          count(*) filter (where event_type='error' OR severity in ('error','critical'))::int AS errors
        FROM telemetry_events
        WHERE organization_id=${org} AND project_id=${projectId}
          AND occurred_at >= date_trunc('hour',now()) - interval '23 hours'
          AND occurred_at <= now()
        GROUP BY 1
      )
      SELECT hours.hour, coalesce(events,0) AS events, coalesce(errors,0) AS errors
      FROM hours LEFT JOIN counts USING(hour) ORDER BY hours.hour
    `);
      const stats = await tx.execute(sql`
      WITH queue AS (
        SELECT count(*) filter (where status='pending')::int AS pending,
          count(*) filter (where status='processing')::int AS processing,
          count(*) filter (where status='failed')::int AS failed
        FROM outbox WHERE organization_id=${org} AND payload->>'projectId'=${projectId}
          AND status IN ('pending','processing','failed')
      ), analysis AS (
        SELECT count(*)::int AS investigations,
          count(*) filter (where a.status='failed')::int AS "failedInvestigations",
          count(*) filter (where a.provider='mock')::int AS simulated
        FROM investigations a JOIN incidents i ON i.id=a.incident_id AND i.organization_id=a.organization_id
        WHERE i.organization_id=${org} AND i.project_id=${projectId} AND a.created_at >= now()-interval '24 hours'
      ), checks AS (
        SELECT count(*)::int AS checks,
          count(*) filter (where status='passed')::int AS passed,
          count(*) filter (where status='failed')::int AS "failedChecks",
          count(*) filter (where status in ('error','timed_out'))::int AS "runnerErrors"
        FROM verification_runs WHERE organization_id=${org} AND project_id=${projectId}
          AND created_at >= now()-interval '24 hours'
      )
      SELECT * FROM queue CROSS JOIN analysis CROSS JOIN checks
    `);
      return { hours: buckets.rows, ...stats.rows[0] };
    },
  );
  return {
    ...result,
    queryMs: Math.round(performance.now() - started),
    asOf: new Date().toISOString(),
  };
}
