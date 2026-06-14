#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";

function parseArgs(argv) {
  const out = {
    logFile: "",
    modelSuccessPattern: "embedded run agent end isError=false",
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--log-file" && next) {
      out.logFile = next.trim();
      i += 1;
    } else if (arg === "--model-success-pattern" && next) {
      out.modelSuccessPattern = next;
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

const args = parseArgs(process.argv.slice(2));

if (!args.logFile) {
  fail("missing --log-file /path/to/gateway.log");
}

const resolvedLogFile = path.resolve(args.logFile);
if (!fs.existsSync(resolvedLogFile)) {
  fail(`log file not found: ${resolvedLogFile}`);
}

const logText = fs.readFileSync(resolvedLogFile, "utf8");

const requiredPatterns = [
  {
    label: "stream proxy env temporarily cleared only for connect",
    pattern: "Temporarily cleared stream proxy env keys for connect()",
  },
  {
    label: "stream proxy env restored after connect",
    pattern: "Restored proxy env keys after stream connect()",
  },
  {
    label: "gateway connected to DingTalk Stream",
    pattern: "DingTalk Stream client connected successfully",
  },
  {
    label: "gateway received DingTalk callback",
    pattern: "DingTalk callback received",
  },
  {
    label: "model run completed without error",
    pattern: args.modelSuccessPattern,
  },
];

const forbiddenPatterns = [
  "LLM request failed: network connection error.",
  "rawErrorPreview=fetch failed",
];

for (const item of requiredPatterns) {
  if (!logText.includes(item.pattern)) {
    fail(`missing evidence: ${item.label} (${item.pattern})`);
  }
  ok(item.label);
}

for (const pattern of forbiddenPatterns) {
  if (logText.includes(pattern)) {
    fail(`unexpected failure pattern still present: ${pattern}`);
  }
  ok(`failure pattern absent: ${pattern}`);
}

console.log(`PASS verified log evidence from ${resolvedLogFile}`);
