import "dotenv/config";
import { createDatabase } from "../packages/db/src/index.js";
import { sql } from "drizzle-orm";

async function run() {
  const url = new URL(process.env.DATABASE_URL!);
  if (
    process.env.NODE_ENV === "production" ||
    !["localhost", "127.0.0.1"].includes(url.hostname) ||
    url.username !== "signalforge_app"
  )
    throw new Error("Use a local synthetic database with the restricted role.");
  const db = createDatabase(url.href, { max: 1 });
  try {
    const { rows } = await db.pool.query(
      "SELECT id FROM organizations ORDER BY created_at DESC LIMIT 100",
    );
    for (const { id } of rows) {
      const done = await db.withTenant("query-baseline", id, async (tx) => {
        const project = (
          await tx.execute<{ project_id: string }>(
            sql`SELECT project_id FROM incidents WHERE organization_id=${id} ORDER BY last_seen_at DESC LIMIT 1`,
          )
        ).rows[0]?.project_id;
        if (!project) return false;
        const sizes = await tx.execute(
          sql`SELECT (SELECT count(*) FROM incidents WHERE organization_id=${id} AND project_id=${project}) AS incidents,(SELECT count(*) FROM telemetry_events WHERE organization_id=${id} AND project_id=${project}) AS events`,
        );
        console.log("Synthetic project sizes", sizes.rows[0]);
        const queries = {
          incidents: sql`SELECT * FROM incidents WHERE organization_id=${id} AND project_id=${project} ORDER BY last_seen_at DESC,id DESC LIMIT 51`,
          events: sql`SELECT count(*) FROM telemetry_events WHERE organization_id=${id} AND project_id=${project} AND occurred_at >= now()-interval '24 hours'`,
        };
        for (const [name, query] of Object.entries(queries)) {
          const plans = await tx.execute(
            sql`EXPLAIN (ANALYZE,BUFFERS) ${query}`,
          );
          const nodes = plans.rows
            .map((row) => String(row["QUERY PLAN"]).split("  (cost")[0]!.trim())
            .filter((line) => / Scan |^Sort$|^Incremental Sort$/.test(line));
          const timings: number[] = [];
          for (let i = 0; i < 33; i++) {
            const start = performance.now();
            await tx.execute(query);
            if (i >= 3) timings.push(performance.now() - start);
          }
          timings.sort((a, b) => a - b);
          console.log(name, {
            nodes,
            samples: timings.length,
            medianMs: ((timings[14]! + timings[15]!) / 2).toFixed(2),
            p95Ms: timings[28]!.toFixed(2),
          });
        }
        return true;
      });
      if (done) return;
    }
    throw new Error("Run the synthetic workflow before measuring queries.");
  } finally {
    await db.close();
  }
}
void run();
