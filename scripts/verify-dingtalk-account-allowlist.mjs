#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";

function parseArgs(argv) {
  const out = {
    logFile: "",
    allowlist: process.env.OPENCLAW_DINGTALK_ACCOUNTS || "",
    knownAccounts: ["default", "studio", "radar", "archer", "compass", "signal", "life"],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--log-file" && next) {
      out.logFile = next.trim();
      i += 1;
    } else if (arg === "--allowlist" && next) {
      out.allowlist = next.trim();
      i += 1;
    } else if (arg === "--known-accounts" && next) {
      out.knownAccounts = next
        .split(",")
        .map((item) => item.trim())
        .filter(Boolean);
      i += 1;
    }
  }

  return out;
}

function fail(message) {
  console.error(`FAIL ${message}`);
  process.exit(1);
}

function ok(message) {
  console.log(`OK ${message}`);
}

function stripAnsi(value) {
  return value.replace(/\x1B\[[0-9;]*m/g, "");
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function buildAccountStartRegex(accountId) {
  return new RegExp(
    `\\[${escapeRegExp(accountId)}\\].*(Initializing\\s+DingTalk\\s+Stream\\s+client|DingTalk\\s+Stream\\s+getEndpoint\\s+succeeded|DingTalk\\s+Stream\\s+connect\\(\\)|DingTalk\\s+Stream\\s+client\\s+connected\\s+successfully)`,
    "i",
  );
}

function buildAccountExitedRegex(accountId) {
  return new RegExp(`\\[${escapeRegExp(accountId)}\\]\\s+channel\\s+exited\\s+without\\s+an\\s+error`, "i");
}

function buildAccountRestartRegex(accountId) {
  return new RegExp(`\\[${escapeRegExp(accountId)}\\]\\s+auto-restart\\s+attempt`, "i");
}

function buildSkipRegex(accountId) {
  return new RegExp(
    `\\[dingtalk\\]\\s+account\\s+skipped\\s+by\\s+OPENCLAW_DINGTALK_ACCOUNTS:\\s*${escapeRegExp(accountId)}`,
    "i",
  );
}

function parseAllowlist(raw) {
  return raw
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function verifyLogFile(logFile, allowlist, knownAccounts) {
  const resolved = path.resolve(logFile);
  if (!fs.existsSync(resolved)) {
    fail(`log file not found: ${resolved}`);
  }
  const logText = stripAnsi(fs.readFileSync(resolved, "utf8"));
  const allowed = new Set(parseAllowlist(allowlist));
  if (allowed.size === 0) {
    fail("missing OPENCLAW_DINGTALK_ACCOUNTS or --allowlist");
  }

  const failurePatterns = [
    "rawError=fetch failed",
    "rawErrorPreview=fetch failed",
    "LLM request failed: network connection error",
    "Send message failed",
    "Reply failed",
    "timeout of 10000ms exceeded",
  ];

  for (const pattern of failurePatterns) {
    if (logText.includes(pattern)) {
      fail(`unexpected failure pattern still present: ${pattern}`);
    }
    ok(`failure pattern absent: ${pattern}`);
  }

  for (const accountId of knownAccounts) {
    const startRegex = buildAccountStartRegex(accountId);
    const exitedRegex = buildAccountExitedRegex(accountId);
    const restartRegex = buildAccountRestartRegex(accountId);
    const skipRegex = buildSkipRegex(accountId);
    if (allowed.has(accountId.toLowerCase())) {
      if (!startRegex.test(logText)) {
        fail(`allowed account did not start/connect: ${accountId}`);
      }
      ok(`allowed account started/connect: ${accountId}`);
      continue;
    }
    if (startRegex.test(logText)) {
      fail(`disallowed account unexpectedly started/connect: ${accountId}`);
    }
    ok(`disallowed account did not start/connect: ${accountId}`);
    if (exitedRegex.test(logText)) {
      fail(`disallowed account unexpectedly logged channel exit: ${accountId}`);
    }
    ok(`disallowed account did not log channel exit: ${accountId}`);
    if (restartRegex.test(logText)) {
      fail(`disallowed account unexpectedly logged auto-restart: ${accountId}`);
    }
    ok(`disallowed account did not log auto-restart: ${accountId}`);
    if (!skipRegex.test(logText)) {
      fail(`missing skip log for disallowed account: ${accountId}`);
    }
    ok(`skip log found for disallowed account: ${accountId}`);
  }
}

const args = parseArgs(process.argv.slice(2));
verifyLogFile(args.logFile, args.allowlist, args.knownAccounts);
console.log("PASS dingtalk account allowlist verification completed");
