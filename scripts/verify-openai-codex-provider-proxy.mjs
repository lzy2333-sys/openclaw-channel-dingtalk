#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { createRequire } from "node:module";

const OPENCLAW_INSTALL_ROOT = "/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw";
const requireFromOpenClaw = createRequire(`${OPENCLAW_INSTALL_ROOT}/package.json`);
const { fetch, getGlobalDispatcher, ProxyAgent, setGlobalDispatcher } = requireFromOpenClaw("undici");

const PROXY_ENV_KEYS = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
  "no_proxy",
];

function parseArgs(argv) {
  const out = {
    logFile: "",
    url: "https://chatgpt.com/backend-api/accounts/check/v4-2023-04-27",
    timeoutMs: 15000,
    replyPatterns: [
      "[DingTalk][AICard] Creating and delivering card",
      "[DingTalk] sendText:",
      "[DingTalk] sendMedia:",
      "用户确认“这回收到消息了”",
      "这回收到消息了",
    ],
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--log-file" && next) {
      out.logFile = next.trim();
      i += 1;
    } else if (arg === "--url" && next) {
      out.url = next.trim();
      i += 1;
    } else if (arg === "--timeout-ms" && next) {
      out.timeoutMs = Number.parseInt(next, 10) || out.timeoutMs;
      i += 1;
    } else if (arg === "--reply-pattern" && next) {
      out.replyPatterns.push(next);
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

function warn(message) {
  console.log(`WARN ${message}`);
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function logIncludesCaseInsensitive(logText, pattern) {
  return new RegExp(escapeRegExp(pattern), "i").test(logText);
}

function summarizeProxyEnv() {
  return Object.fromEntries(
    PROXY_ENV_KEYS.map((key) => [key, process.env[key] ? "set" : "unset"]),
  );
}

async function verifyDispatcherNormalization() {
  const modulePath = `${OPENCLAW_INSTALL_ROOT}/dist/undici-global-dispatcher-C0j9tfca.js`;
  const { ensureGlobalUndiciEnvProxyDispatcher } = await import(modulePath);

  const httpsProxy = process.env.HTTPS_PROXY || process.env.https_proxy || "";
  const httpProxy = process.env.HTTP_PROXY || process.env.http_proxy || httpsProxy;
  const fallbackProxy = httpProxy || httpsProxy;
  if (!fallbackProxy) {
    fail("missing HTTP_PROXY/HTTPS_PROXY for dispatcher normalization probe");
  }

  setGlobalDispatcher(new ProxyAgent(fallbackProxy));
  const before = getGlobalDispatcher()?.constructor?.name || "unknown";
  ensureGlobalUndiciEnvProxyDispatcher();
  const after = getGlobalDispatcher()?.constructor?.name || "unknown";

  if (!String(after).includes("EnvHttpProxyAgent")) {
    fail(`dispatcher normalization failed: before=${before} after=${after}`);
  }

  ok(`dispatcher normalized from ${before} to ${after}`);
}

async function verifyLiveFetch(url, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  timer.unref?.();

  try {
    const response = await fetch(url, {
      method: "GET",
      signal: controller.signal,
      redirect: "manual",
      headers: {
        "user-agent": "openclaw-openai-codex-proxy-verify",
      },
    });
    ok(`live fetch completed without transport failure: status=${response.status}`);
  } catch (error) {
    fail(`live fetch failed: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    clearTimeout(timer);
  }
}

function verifyLogFile(logFile, args) {
  const resolved = path.resolve(logFile);
  if (!fs.existsSync(resolved)) {
    fail(`log file not found: ${resolved}`);
  }

  const logText = fs.readFileSync(resolved, "utf8");
  const requiredPatterns = ["DingTalk callback received"];
  const forbiddenPatterns = [
    "LLM request failed: network connection error",
    "rawError=fetch failed",
    "rawErrorPreview=fetch failed",
    "Send message failed: timeout of 10000ms exceeded",
    "Reply failed: timeout of 10000ms exceeded",
    "Error processing message: timeout of 10000ms exceeded",
    "Send message failed:",
    "Reply failed:",
  ];
  const inboundRegex = /Inbound:\s+from=/i;
  const connectRestoreRegex =
    /Restored\s+proxy\s+env\s+keys\s+after\s+(DingTalk\s+)?(stream\s+)?connect\(\)/i;
  const outboundRestoreRegex =
    /Restored\s+proxy\s+env\s+keys\s+after\s+DingTalk\s+outbound\s+API/i;
  const connectClearRegex =
    /Temporarily\s+cleared\s+(stream\s+)?proxy\s+env\s+keys\s+for\s+((DingTalk\s+)?connect\(\)|connect\(\))/i;
  const outboundClearRegex =
    /Temporarily\s+cleared\s+proxy\s+env\s+keys\s+for\s+DingTalk\s+outbound\s+API/i;
  const ackRecallSuccessPattern = "Native ack reaction recall succeeded";

  for (const pattern of requiredPatterns) {
    if (!logText.includes(pattern)) {
      fail(`missing required log pattern: ${pattern}`);
    }
    ok(`found log pattern: ${pattern}`);
  }

  for (const pattern of forbiddenPatterns) {
    if (logText.includes(pattern)) {
      fail(`unexpected failure pattern still present: ${pattern}`);
    }
    ok(`failure pattern absent: ${pattern}`);
  }

  if (!inboundRegex.test(logText)) {
    fail("missing required log pattern: inbound callback marker (/Inbound:\\s+from=/i)");
  }
  ok("found log pattern: inbound callback marker (/Inbound:\\s+from=/i)");

  if (!connectRestoreRegex.test(logText)) {
    fail("missing DingTalk connect proxy restore evidence in log");
  }
  ok("found DingTalk connect proxy restore evidence");

  if (!outboundRestoreRegex.test(logText)) {
    fail("missing DingTalk outbound API proxy restore evidence in log");
  }
  ok("found DingTalk outbound API proxy restore evidence");

  const hasLegacyGlobalClearLog = logIncludesCaseInsensitive(logText, "[DingTalk] Cleared stream proxy env keys:");
  if (hasLegacyGlobalClearLog) {
    fail("legacy global proxy clear log still present");
  }
  ok("legacy global proxy clear log absent");

  const hasConnectScopedClearLog = connectClearRegex.test(logText);
  if (hasConnectScopedClearLog) {
    ok("found scoped DingTalk connect proxy clear log");
  } else {
    warn("scoped DingTalk connect proxy clear log not found; current run may not have needed connect bypass logging");
  }

  const hasOutboundScopedClearLog = outboundClearRegex.test(logText);
  if (hasOutboundScopedClearLog) {
    ok("found scoped DingTalk outbound proxy clear log");
  } else {
    warn("scoped DingTalk outbound proxy clear log not found; current run may not have needed outbound bypass logging");
  }

  const replyPattern = args.replyPatterns.find((pattern) => logText.includes(pattern));
  const hasAckRecallSuccess = logText.includes(ackRecallSuccessPattern);
  if (replyPattern) {
    ok(`success evidence found via reply/send or user confirmation: ${replyPattern}`);
  } else if (hasAckRecallSuccess) {
    ok(`success evidence found via ack lifecycle completion: ${ackRecallSuccessPattern}`);
  } else {
    fail(
      "missing success evidence: expected user-received confirmation, reply/send success marker, or Native ack reaction recall succeeded",
    );
  }
}

const args = parseArgs(process.argv.slice(2));
const proxySummary = summarizeProxyEnv();

console.log("Proxy env summary:");
console.log(JSON.stringify(proxySummary, null, 2));

if (
  !process.env.HTTP_PROXY &&
  !process.env.HTTPS_PROXY &&
  !process.env.ALL_PROXY &&
  !process.env.http_proxy &&
  !process.env.https_proxy &&
  !process.env.all_proxy
) {
  fail("no proxy environment variables are visible to the current Node process");
}

ok("current Node process can see proxy environment variables");
await verifyDispatcherNormalization();
await verifyLiveFetch(args.url, args.timeoutMs);

if (args.logFile) {
  verifyLogFile(args.logFile, args);
} else {
  warn("no --log-file provided; skipped gateway log verification");
}

console.log("PASS openai-codex provider proxy verification completed");
