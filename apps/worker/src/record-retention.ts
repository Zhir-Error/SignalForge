import { sql } from "drizzle-orm";
import type { createDatabase } from "@signalforge/db";

type Policy = { evidenceDays: number; auditDays: number };

// Called inside the existing daily tenant loop. Zero disables each independent purge.
export async function purgeExpiredRecords(
  database: ReturnType<typeof createDatabase>,
  organizationId: string,
  policy: Policy,
) {
  if (!policy.evidenceDays && !policy.auditDays) return;
  if (
    !Object.values(policy).every(
      (days) => Number.isInteger(days) && days >= 0 && days <= 3650,
    )
  )
    throw new Error("INVALID_RETENTION_POLICY");
  const evidenceCutoff = new Date(
    Date.now() - policy.evidenceDays * 86400000,
  ).toISOString();
  const auditCutoff = new Date(
    Date.now() - policy.auditDays * 86400000,
  ).toISOString();
  for (let batch = 0; batch < 20; batch++) {
    const more = await database.withTenant(
      "signalforge-retention",
      organizationId,
      async (tx) => {
        // Deleting an investigation also removes its saved snapshot, results and citations.
        const investigations = policy.evidenceDays
          ? ((
              await tx.execute(sql`
        DELETE FROM investigations WHERE organization_id=${organizationId} AND id IN (
          SELECT id FROM investigations WHERE organization_id=${organizationId}
            AND status IN ('completed','failed','cancelled') AND finished_at < ${evidenceCutoff}
          ORDER BY finished_at,id LIMIT 500 FOR UPDATE SKIP LOCKED
        )
      `)
            ).rowCount ?? 0)
          : 0;
        // Retry records enforce a lifetime cap. They must survive as long as their investigation.
        const audits = policy.auditDays
          ? ((
              await tx.execute(sql`
        DELETE FROM audit_logs WHERE organization_id=${organizationId} AND id IN (
          SELECT a.id FROM audit_logs a WHERE a.organization_id=${organizationId} AND a.created_at<${auditCutoff}
            AND NOT (a.action='investigation.retry_requested' AND EXISTS (
              SELECT 1 FROM investigations i WHERE i.organization_id=a.organization_id AND i.id::text=a.resource_id
            ))
          ORDER BY a.created_at,a.id LIMIT 500 FOR UPDATE SKIP LOCKED
        )
      `)
            ).rowCount ?? 0)
          : 0;
        if (investigations || audits) {
          await tx.execute(sql`INSERT INTO audit_logs(organization_id,action,resource_type,metadata)
        VALUES (${organizationId},'records.retention_purged','retention',${JSON.stringify({ investigations, audits, ...policy })}::jsonb)`);
        }
        return investigations === 500 || audits === 500;
      },
    );
    if (!more) break;
  }
}
