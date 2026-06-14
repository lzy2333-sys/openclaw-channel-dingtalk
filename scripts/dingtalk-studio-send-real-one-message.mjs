#!/usr/bin/env node

import { readFileSync } from "node:fs";
import axios from "axios";

const OPENCLAW_CONFIG_PATH = "/home/linziyao/.openclaw/openclaw.json";
const STUDIO_TARGETS_PATH =
  "/home/linziyao/.openclaw/agents/studio/sessions/dingtalk-state/targets.directory.account-c3R1ZGlv.json";
const MESSAGE_TEXT = "studio outbound real smoke test from OpenClaw";
const PROXY_ENV_KEYS = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
];

function mask(value) {
  if (!value || value.length <= 10) {
    return "***";
  }
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function logLine(level, message, extra) {
  const suffix = extra ? ` ${JSON.stringify(extra)}` : "";
  console.log(`${new Date().toISOString()} ${level} ${message}${suffix}`);
}

function disableProxyEnvForThisProcess() {
  const summary = {};
  for (const key of PROXY_ENV_KEYS) {
    summary[key] = process.env[key] ? "set" : "unset";
    delete process.env[key];
  }
  return summary;
}

function loadStudioConfig() {
  const cfg = JSON.parse(readFileSync(OPENCLAW_CONFIG_PATH, "utf8"));
  const dingtalk = cfg?.channels?.dingtalk;
  if (!dingtalk) {
    throw new Error("channels.dingtalk not found in openclaw.json");
  }
  const studio = dingtalk.accounts?.studio;
  if (!studio) {
    throw new Error("channels.dingtalk.accounts.studio not found in openclaw.json");
  }
  const merged = {
    ...Object.fromEntries(Object.entries(dingtalk).filter(([key]) => key !== "accounts")),
    ...studio,
  };
  if (!merged.clientId || !merged.clientSecret) {
    throw new Error("studio clientId/clientSecret missing");
  }
  return {
    channel: "studio",
    name: String(merged.name || "Studio Bot"),
    clientId: String(merged.clientId).trim(),
    clientSecret: String(merged.clientSecret).trim(),
    robotCode: String(merged.robotCode || merged.clientId).trim(),
  };
}

function loadConfirmedSelfTarget() {
  const raw = JSON.parse(readFileSync(STUDIO_TARGETS_PATH, "utf8"));
  const users = raw?.users || {};
  const candidates = Object.values(users).filter((entry) => {
    return entry && typeof entry === "object" && String(entry.currentDisplayName || "").trim() === "林子尧";
  });
  if (candidates.length !== 1) {
    throw new Error(`Expected exactly one confirmed self target named 林子尧, got ${candidates.length}`);
  }
  const target = candidates[0];
  const staffId = String(target.staffId || "").trim();
  if (!staffId) {
    throw new Error("Confirmed self target is missing staffId");
  }
  return {
    targetType: "userId",
    targetId: staffId,
    targetMasked: mask(staffId),
    displayName: "林子尧",
    source: STUDIO_TARGETS_PATH,
  };
}

async function getAccessToken(clientId, clientSecret) {
  const response = await axios.post(
    "https://api.dingtalk.com/v1.0/oauth2/accessToken",
    {
      appKey: clientId,
      appSecret: clientSecret,
    },
    {
      headers: { "Content-Type": "application/json" },
      proxy: false,
      timeout: 15000,
    },
  );
  return response.data?.accessToken;
}

async function main() {
  const proxyEnvBeforeBypass = disableProxyEnvForThisProcess();
  const studio = loadStudioConfig();
  const target = loadConfirmedSelfTarget();

  logLine("info", "about to send one real message", {
    sendMode: "real",
    targetType: target.targetType,
    targetMasked: target.targetMasked,
    channel: studio.channel,
    robotCode: mask(studio.robotCode),
    messageText: MESSAGE_TEXT,
    proxyBypass: true,
    proxyEnvBeforeBypass,
    targetSource: target.source,
    targetDisplayName: target.displayName,
  });

  const accessToken = await getAccessToken(studio.clientId, studio.clientSecret);
  if (!accessToken) {
    throw new Error("Failed to obtain access token");
  }

  const payload = {
    robotCode: studio.robotCode,
    userIds: [target.targetId],
    msgKey: "sampleText",
    msgParam: JSON.stringify({ content: MESSAGE_TEXT }),
  };

  const response = await axios.post(
    "https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend",
    payload,
    {
      headers: {
        "x-acs-dingtalk-access-token": accessToken,
        "Content-Type": "application/json",
      },
      proxy: false,
      timeout: 15000,
      validateStatus: () => true,
    },
  );

  const data = response.data;
  const requestId =
    response.headers?.["x-acs-request-id"] ||
    response.headers?.["x-request-id"] ||
    data?.requestId ||
    null;
  const messageId = data?.messageId || data?.processQueryKey || null;
  const errcode = data?.errcode ?? data?.code ?? (response.status >= 400 ? response.status : 0);
  const errmsg = data?.errmsg ?? data?.message ?? response.statusText ?? null;

  logLine("info", "send finished", {
    realSent: response.status >= 200 && response.status < 300 && !data?.code && !data?.errcode,
    sendWay: "工作通知/应用触达(userIds)",
    targetType: target.targetType,
    targetMasked: target.targetMasked,
    channel: studio.channel,
    robotCode: mask(studio.robotCode),
    errcode,
    errmsg,
    requestId,
    messageId,
    httpStatus: response.status,
  });
}

await main();
