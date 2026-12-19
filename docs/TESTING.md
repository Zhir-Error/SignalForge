# Testing SignalForge

Use a disposable PostgreSQL cluster. Tests create accounts, events, invitations and audit records. The retention integration test runs a purge across the test database. Keep production data and credentials out of the test environment.

## Run the checks

Follow [local setup](../README.md#local-development-setup) through the migration step. Keep the databases running and stop the application processes before Playwright starts them. The browser configuration forces the mock provider, disables outbound mail and lowers quotas to test rejections.

```powershell
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm audit
pnpm audit --prod
node scripts/scan-secrets.mjs
pnpm db:verify-migrations
pnpm test
pnpm build
pnpm exec playwright install chromium
pnpm e2e
pnpm db:measure
pnpm db:restore-drill
```

The Git history check requires a checkout with full history. The migration verification command needs PowerShell, PostgreSQL client tools and an owner with database creation privileges. The restore drill needs PostgreSQL client tools matching the server and an isolated local database named `signalforge`. It expects populated projects, incidents, investigations, evidence and verification runs. Run it after the browser workflow when other writers have stopped.

For a separate service smoke test, start `pnpm dev` and run `pnpm smoke:workflow` in a second terminal. Keep the demo database separate from tenant data.

## What the tests cover

| Layer                         | Coverage                                                                                                                                                                                                                                               |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Domain and provider contracts | Redaction, fingerprints, lifecycle rules, citation validation, provider errors and token metadata, deterministic analysis of both synthetic cases                                                                                                      |
| API contract                  | The method and path of each Fastify application handler in the routes and demo modules matches OpenAPI. Better Auth owns the wildcard identity routes. Separate tests check signed cursor parameters.                                                  |
| PostgreSQL                    | Restricted role, tenant context and pooled connections, scoped keys and rotation, ingestion replay, correlation, recovery leases, retry caps, cancellation, activity isolation and record retention                                                    |
| Account recovery              | A test transport captures the link. Checks compare responses for existing and unknown accounts, consume a token once, reject reuse, invalidate prior sessions and verify the new password.                                                             |
| Public Chromium replay        | Keyboard activation, focus, reduced-motion preference, 360-pixel viewport, linked evidence, both configuration checks, reset, rejection of unregistered input and absence of workspace API calls                                                       |
| Workspace Chromium workflow   | Onboarding, tenant boundaries, malformed and duplicate events, pagination, sign-out, invitation expiry and revocation, role restrictions, stream closure, retry success and rate limits, registered checks, JSON download, activity and owner deletion |
| Recovery                      | In-memory logical dump, restore to a generated database, five matching row counts, forced row-level security and scoped runtime reads                                                                                                                  |

The full CI workflow and its logs are available in [GitHub Actions](https://github.com/Zhir-Error/SignalForge/actions/workflows/ci.yml). The main browser suite uses PostgreSQL outbox polling. A separate Compose job builds production images, starts Redis, migrates fresh databases, exercises the web interface in Chromium and checks that BullMQ recorded completed jobs. To run this check locally, start the [containerized stack](../README.md#optional-run-the-app-services-in-docker) with the mock provider, install Chromium as above and run `node scripts/compose-smoke.mjs`. It creates a synthetic workspace on localhost. Previous local Compose testing also exercised recovery from an unavailable queue and terminal poison jobs.

## Query baseline

On December 19, 2026, a Windows PostgreSQL 18 run used a local synthetic project containing three incidents and 37 events. The benchmark used one restricted-role connection and one tenant transaction. It discarded three warm-up executions, then timed 30 sequential executions of each query including the client round trip.

| Query                          |  Median |     p95 | Observed plan                               |
| ------------------------------ | ------: | ------: | ------------------------------------------- |
| Latest incident page, limit 51 | 0.73 ms | 0.92 ms | Sequential scan on the small incident table |
| Event count over 24 hours      | 0.48 ms | 0.89 ms | Index scan using `events_org_id_uq`         |

These figures describe a small, warm development fixture. They do not establish throughput or production latency. Before setting targets, test representative tenant sizes, concurrent writes, cold caches and the expected pool size. Review the project/time indexes against those plans before tuning.
