import "dotenv/config";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import {
  createDatabase,
  auditLogs,
  organizations,
  projects,
  incidents,
  investigations,
  outbox,
  telemetryEvents,
} from "../packages/db/src/index.js";
import { projectActivity } from "../apps/api/src/activity.js";
import { purgeExpiredRecords } from "../apps/worker/src/record-retention.js";

describe.skipIf(!process.env.DATABASE_URL)("project operations", () => {
  it("counts project activity, prunes only expired records, and preserves retry limits", async () => {
    const db = createDatabase(process.env.DATABASE_URL!);
    const organizationId = randomUUID(),
      projectId = randomUUID(),
      otherId = randomUUID(),
      incidentId = randomUUID();
    const oldId = randomUUID(),
      activeId = randomUUID(),
      recentId = randomUUID();
    const old = new Date(Date.now() - 40 * 86400000),
      now = new Date();
    const member = {
      organizationId,
      actor: { userId: "ops", email: "ops@example.test", displayName: "Test" },
      role: "owner" as const,
    };
    try {
      await db.db
        .insert(organizations)
        .values({
          id: organizationId,
          name: "Activity",
          slug: "ops-" + organizationId,
        });
      await db.withTenant("ops", organizationId, async (tx) => {
        await tx.insert(projects).values([
          { id: projectId, organizationId, name: "Checkout", slug: "checkout" },
          { id: otherId, organizationId, name: "Other", slug: "other" },
        ]);
        await tx
          .insert(incidents)
          .values({
            id: incidentId,
            organizationId,
            projectId,
            title: "Fixture",
            firstSeenAt: old,
            lastSeenAt: now,
            groupingVersion: "v1",
            fingerprint: "a".repeat(64),
          });
        const base = {
          organizationId,
          incidentId,
          model: "test",
          provider: "mock",
          promptVersion: "v1",
        };
        await tx.insert(investigations).values([
          {
            ...base,
            id: oldId,
            status: "completed",
            finishedAt: old,
            createdAt: old,
          },
          {
            ...base,
            id: activeId,
            status: "running",
            startedAt: old,
            createdAt: old,
          },
          { ...base, id: recentId, status: "failed", finishedAt: now },
        ]);
        await tx.insert(auditLogs).values([
          {
            organizationId,
            action: "investigation.retry_requested",
            resourceId: recentId,
            resourceType: "investigation",
            createdAt: old,
          },
          {
            organizationId,
            action: "expired",
            resourceType: "project",
            createdAt: old,
          },
          { organizationId, action: "recent", resourceType: "project" },
        ]);
        const event = {
          organizationId,
          eventType: "error",
          severity: "error",
          message: "fixture",
          occurredAt: now,
        };
        await tx.insert(telemetryEvents).values([
          { ...event, projectId },
          { ...event, projectId: otherId },
          { ...event, projectId, occurredAt: old },
        ]);
        await tx.insert(outbox).values([
          {
            organizationId,
            topic: "event.correlation",
            status: "failed",
            payload: { projectId },
          },
          {
            organizationId,
            topic: "event.correlation",
            status: "failed",
            payload: { projectId: otherId },
          },
        ]);
      });
      const snapshot = await projectActivity(db, member, projectId);
      expect(snapshot.hours).toHaveLength(24);
      expect(snapshot.hours.reduce((n, h) => n + h.errors, 0)).toBe(1);
      expect(snapshot).toMatchObject({
        failed: 1,
        investigations: 1,
        failedInvestigations: 1,
        simulated: 1,
        checks: 0,
      });
      await purgeExpiredRecords(db, organizationId, {
        evidenceDays: 0,
        auditDays: 0,
      });
      const history = () =>
        db.withTenant("ops", organizationId, (tx) =>
          tx
            .select()
            .from(auditLogs)
            .where(eq(auditLogs.organizationId, organizationId)),
        );
      expect(await history()).toHaveLength(3);
      await purgeExpiredRecords(db, organizationId, {
        evidenceDays: 30,
        auditDays: 30,
      });
      expect((await history()).map((a) => a.action).sort()).toEqual([
        "investigation.retry_requested",
        "recent",
        "records.retention_purged",
      ]);
      const remaining = await db.withTenant("ops", organizationId, (tx) =>
        tx
          .select()
          .from(investigations)
          .where(eq(investigations.organizationId, organizationId)),
      );
      expect(remaining.map((r) => r.id).sort()).toEqual(
        [activeId, recentId].sort(),
      );
    } finally {
      await db.db
        .delete(organizations)
        .where(eq(organizations.id, organizationId));
      await db.close();
    }
  });
});
