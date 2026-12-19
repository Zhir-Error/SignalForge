import "dotenv/config";
import { execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import assert from "node:assert/strict";

// Disposable local/CI fixtures only. No dump file, connection string or row data is logged.
const source = new URL(process.env.MIGRATION_DATABASE_URL);
const runtime = new URL(process.env.DATABASE_URL);
const container =
  process.env.CI === "true" ? process.env.POSTGRES_TEST_CONTAINER : undefined;
if (
  !["localhost", "127.0.0.1"].includes(source.hostname) ||
  source.host !== runtime.host ||
  source.pathname !== runtime.pathname ||
  source.pathname !== "/signalforge" ||
  runtime.username !== "signalforge_app" ||
  source.username !== "signalforge_owner" ||
  process.env.NODE_ENV === "production"
) {
  throw new Error(
    "Use the local synthetic signalforge database and separate owner and runtime roles.",
  );
}
if (container && !/^[a-f0-9]{12,64}$/.test(container))
  throw new Error("Invalid Postgres service container.");
const target = "sf_restore_" + randomBytes(10).toString("hex");
const started = performance.now();
function run(command, args, role = source, input) {
  const params = ["-U", role.username, ...args];
  // In CI use the exact server image's client version on its own Unix socket.
  return execFileSync(
    container ? "docker" : command,
    container ? ["exec", "-i", container, command, ...params] : params,
    {
      input,
      env: {
        ...process.env,
        PGHOST: source.hostname,
        PGPORT: source.port || "5432",
        PGPASSWORD: decodeURIComponent(role.password),
      },
      windowsHide: true,
      timeout: 90000,
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["pipe", "pipe", "pipe"],
    },
  );
}
function query(db, sql, role = source) {
  return run(
    "psql",
    ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", "-d", db],
    role,
    sql,
  )
    .toString()
    .trim();
}
const counts =
  "SELECT (SELECT count(*) FROM projects),(SELECT count(*) FROM incidents),(SELECT count(*) FROM investigations),(SELECT count(*) FROM evidence_items),(SELECT count(*) FROM verification_runs);";
const expected = query("signalforge", counts);
if (!expected.split("|").every((value) => Number(value) > 0))
  throw new Error(
    "Complete a synthetic incident, investigation and check before the drill.",
  );
const archive = run("pg_dump", ["--format=custom", "-d", "signalforge"]);
run("createdb", ["--template=template0", target]);
try {
  run(
    "pg_restore",
    ["--exit-on-error", "--single-transaction", "-d", target],
    source,
    archive,
  );
  assert.equal(
    query(target, counts),
    expected,
    "Restored row counts differ. Stop concurrent writers before retrying.",
  );
  assert.equal(
    query(
      target,
      "SELECT relrowsecurity AND relforcerowsecurity FROM pg_class WHERE oid='public.projects'::regclass;",
    ),
    "t",
  );
  assert.equal(query(target, "SELECT count(*) FROM projects;", runtime), "0");
  const tenant = query(target, "SELECT organization_id FROM projects LIMIT 1;");
  assert.match(tenant, /^[0-9a-f-]{36}$/);
  assert.equal(
    query(
      target,
      "BEGIN; SET LOCAL app.organization_id = '" +
        tenant +
        "'; SELECT count(*) > 0 AND bool_and(organization_id::text = '" +
        tenant +
        "') FROM projects; ROLLBACK;",
      runtime,
    ),
    "t",
  );
  console.log(
    "Restore verified. Five table counts matched and restricted-role isolation passed in " +
      Math.round(performance.now() - started) +
      " ms.",
  );
} finally {
  run("dropdb", [target]);
}
