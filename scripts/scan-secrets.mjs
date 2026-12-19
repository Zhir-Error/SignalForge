import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { once } from "node:events";

// Inspect added lines across reachable history. Never echo the matching content.
const rules = [
  ["private key", /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/],
  ["GitHub credential", /\b(?:gh[pousr]_[\w]{36,}|github_pat_[\w]{60,})\b/],
  ["AWS access key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  [
    "provider secret",
    /\b(?:sk-(?:proj-)?[\w-]{32,}|re_[\w-]{28,}|xox[baprs]-[\w-]{24,})\b/,
  ],
  [
    "environment secret",
    /^\s*(?:AUTH_SECRET|VERIFICATION_RUNNER_SECRET|RESEND_API_KEY|AI_API_KEY|DEMO_API_KEY)\s*=\s*["']?(?!replace-with-|ci-only-|ci-runner-)[A-Za-z0-9_./+-]{24,}/i,
  ],
];
const git = spawn(
  "git",
  [
    "log",
    "--all",
    "--no-ext-diff",
    "--no-textconv",
    "--format=commit %H",
    "--unified=0",
    "-p",
    "--",
    ".",
  ],
  { stdio: ["ignore", "pipe", "inherit"] },
);
const completion = once(git, "close");
let commit = "";
let path = "";
let failures = 0;
function report(kind) {
  failures++;
  console.error(
    "Possible " + kind + " in " + JSON.stringify(path) + " at " + commit,
  );
}
for await (const line of createInterface({
  input: git.stdout,
  crlfDelay: Infinity,
})) {
  if (line.startsWith("commit ")) commit = line.slice(7);
  if (line.startsWith("+++ b/")) {
    path = line.slice(6);
    if (
      /(?:^|\/)\.env(?:\.(?:local|production|development|test)(?:\.local)?)?$/.test(
        path,
      )
    )
      report("environment file");
  } else if (line.startsWith("+")) {
    for (const [name, pattern] of rules)
      if (pattern.test(line.slice(1))) report(name);
  }
}
const [code] = await completion;
if (code !== 0 || !commit) throw new Error("Git history scan did not complete");
if (failures) process.exitCode = 1;
else
  console.log(
    "No matches for the configured secret patterns in reachable Git history.",
  );
