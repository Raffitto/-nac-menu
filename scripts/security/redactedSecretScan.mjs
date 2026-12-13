/**
 * Local secret scan. Prints kinds, paths, and short fingerprints only.
 * It does not print secret values and it does not call a remote scanner.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const PATTERNS = [
  { kind: "private_key", severity: "critical", re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { kind: "github_token", severity: "critical", re: /\b(?:ghp_|github_pat_)[A-Za-z0-9_]{20,}/ },
  { kind: "aws_access_key", severity: "critical", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { kind: "stripe_live_key", severity: "critical", re: /\bsk_live_[A-Za-z0-9]{8,}/ },
  { kind: "slack_token", severity: "high", re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/ },
  { kind: "openai_key", severity: "critical", re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/ },
  { kind: "anthropic_key", severity: "critical", re: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { kind: "netlify_token", severity: "high", re: /\bnfp_[A-Za-z0-9]{20,}/ },
  { kind: "database_url", severity: "high", re: /\b(?:postgres|postgresql|mysql):\/\/[^:\s]+:[^@\s]+@/ },
  { kind: "jwt", severity: "review", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { kind: "service_role_assignment", severity: "critical", re: /SERVICE_ROLE[A-Z0-9_]*\s*=\s*['"][^'"]{12,}['"]/ },
];

function fingerprint(value) {
  return createHash("sha256").update(String(value)).digest("hex").slice(0, 12);
}

function jwtRole(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    return String(payload?.role || "unknown");
  } catch {
    return "unreadable";
  }
}

export function classifyLine(line) {
  const findings = [];
  for (const pattern of PATTERNS) {
    const match = line.match(pattern.re);
    if (!match) continue;
    const value = match[0];
    let severity = pattern.severity;
    let note = "";
    if (pattern.kind === "jwt") {
      const role = jwtRole(value);
      note = `jwt_role:${role}`;
      severity = role === "service_role" ? "critical" : "low";
    }
    if (pattern.kind === "service_role_assignment" && /REPLACE|example|<.*>/.test(value)) severity = "low";
    findings.push({ kind: pattern.kind, severity, fingerprint: fingerprint(value), note });
  }
  return findings;
}

function trackedFiles(root) {
  const out = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" });
  return out.split("\n").map((line) => line.trim()).filter(Boolean);
}

function scanFile(root, relative) {
  const full = path.join(root, relative);
  let text = "";
  try {
    const stat = fs.statSync(full);
    if (!stat.isFile() || stat.size > 2_000_000) return [];
    text = fs.readFileSync(full, "utf8");
  } catch {
    return [];
  }
  const rows = [];
  text.split("\n").forEach((line, index) => {
    for (const finding of classifyLine(line)) {
      rows.push({ ...finding, path: relative, line: index + 1 });
    }
  });
  return rows;
}

function scanHistory(root) {
  let log = "";
  try {
    log = execFileSync(
      "git",
      ["log", "--all", "--pretty=format:%H", "--name-only", "-G", "ghp_|github_pat_|AKIA[0-9A-Z]{16}|BEGIN [A-Z ]*PRIVATE KEY|sk_live_|sk-ant-"],
      { cwd: root, encoding: "utf8", maxBuffer: 8_000_000 },
    );
  } catch (error) {
    if (error?.status === 1) return [];
    return [{ kind: "history_scan", severity: "review", note: "history_scan_unavailable" }];
  }
  const commits = [];
  let current = "";
  for (const line of log.split("\n")) {
    if (/^[0-9a-f]{40}$/.test(line.trim())) {
      current = line.trim();
      continue;
    }
    const file = line.trim();
    if (!file || !current) continue;
    commits.push({ kind: "history_pattern", severity: "review", commit: current.slice(0, 12), path: file });
  }
  return commits;
}

function pathToFileURL(file) {
  return new URL(`file://${path.resolve(file)}`);
}

function main() {
  const root = process.cwd();
  const files = trackedFiles(root);
  const current = files.flatMap((file) => scanFile(root, file));
  const history = scanHistory(root);
  const summary = {
    trackedFiles: files.length,
    currentFindings: current.length,
    historyTouches: history.length,
    current,
    history,
  };
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
