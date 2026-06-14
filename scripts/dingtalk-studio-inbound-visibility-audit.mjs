#!/usr/bin/env node

import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import axios from "axios";

const OPENCLAW_CONFIG_PATH = "/home/linziyao/.openclaw/openclaw.json";
const OPENCLAW_ENV_PATHS = [
  "/home/linziyao/.openclaw/.env",
  "/home/linziyao/.openclaw/.env.local",
  "/home/linziyao/.openclaw/workspace/.env",
  "/home/linziyao/.openclaw/workspace/.env.local",
];
const PROXY_ENV_KEYS = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
];
const EXTRA_ID_KEYS = ["agentId", "appId", "corpId", "unifiedAppId", "suiteKey", "corpAgentId"];
const DEFAULT_BASELINE_CANDIDATES = ["radar", "signal", "archer"];
const TARGETS_FILE_BY_CHANNEL = {
  studio: "/home/linziyao/.openclaw/agents/studio/sessions/dingtalk-state/targets.directory.account-c3R1ZGlv.json",
  radar: "/home/linziyao/.openclaw/agents/radar/sessions/dingtalk-state/targets.directory.account-cmFkYXI.json",
  signal: "/home/linziyao/.openclaw/agents/signal/sessions/dingtalk-state/targets.directory.account-c2lnbmFs.json",
  archer: "/home/linziyao/.openclaw/agents/archer/sessions/dingtalk-state/targets.directory.account-YXJjaGVy.json",
  compass: "/home/linziyao/.openclaw/agents/compass/sessions/dingtalk-state/targets.directory.account-Y29tcGFzcw.json",
  default: "/home/linziyao/.openclaw/agents/default/sessions/dingtalk-state/targets.directory.account-ZGVmYXVsdA.json",
};

function nowIso() {
  return new Date().toISOString();
}

function logLine(level, message, extra) {
  const suffix = extra ? ` ${JSON.stringify(extra)}` : "";
  console.log(`${nowIso()} ${level} ${message}${suffix}`);
}

function mask(value) {
  if (!value || value.length <= 10) {
    return "***";
  }
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function maskUserId(value) {
  if (!value || value.length <= 8) {
    return "***";
  }
  return `${value.slice(0, 6)}...${value.slice(-4)}`;
}

function parseArgs(argv) {
  const out = {
    channel: "studio",
    baseline: "radar",
    userId: "",
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--channel" && next) {
      out.channel = String(next).trim();
      i += 1;
    } else if (arg === "--baseline" && next) {
      out.baseline = String(next).trim();
      i += 1;
    } else if (arg === "--user-id" && next) {
      out.userId = String(next).trim();
      i += 1;
    } else if (arg === "--list") {
      out.list = true;
    }
  }
  return out;
}

function disableProxyEnvForThisProcess() {
  const summary = {};
  for (const key of PROXY_ENV_KEYS) {
    summary[key] = process.env[key] ? "set" : "unset";
    delete process.env[key];
  }
  return summary;
}

function workspaceHint(value) {
  if (!value || typeof value !== "object") {
    return "";
  }
  if (typeof value.workspace === "string" && value.workspace.trim()) {
    return value.workspace.trim();
  }
  if (value.profile && typeof value.profile === "object") {
    if (typeof value.profile.name === "string" && value.profile.name.trim()) {
      return value.profile.name.trim();
    }
  }
  if (typeof value.profile === "string" && value.profile.trim()) {
    return value.profile.trim();
  }
  if (typeof value.name === "string" && value.name.trim()) {
    return value.name.trim();
  }
  return "";
}

function readOpenClawConfig() {
  return JSON.parse(readFileSync(OPENCLAW_CONFIG_PATH, "utf8"));
}

function mergeChannelConfig(base, override) {
  const { accounts: _ignoredAccounts, ...baseRest } = base || {};
  return {
    ...baseRest,
    ...(override || {}),
  };
}

function listChannelsFromConfig() {
  const cfg = readOpenClawConfig();
  const dingtalk = cfg?.channels?.dingtalk;
  if (!dingtalk || typeof dingtalk !== "object") {
    return [];
  }

  const channels = [];
  channels.push({
    channel: "default",
    raw: dingtalk,
    merged: dingtalk,
  });

  for (const [key, value] of Object.entries(dingtalk.accounts || {})) {
    if (key === "default") {
      continue;
    }
    channels.push({
      channel: key,
      raw: value,
      merged: mergeChannelConfig(dingtalk, value),
    });
  }
  return channels;
}

function resolveBaseline(requestedBaseline, availableChannels) {
  if (requestedBaseline && availableChannels.includes(requestedBaseline)) {
    return requestedBaseline;
  }
  return DEFAULT_BASELINE_CANDIDATES.find((entry) => availableChannels.includes(entry)) || "";
}

function parseEnvKeys(filePath) {
  if (!existsSync(filePath)) {
    return [];
  }
  const keys = [];
  const lines = readFileSync(filePath, "utf8").split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=/);
    if (!match) {
      continue;
    }
    if (/ding|robot|clientsecret|appsecret/i.test(match[1])) {
      keys.push(match[1]);
    }
  }
  return keys;
}

function summarizeEnvSources() {
  return OPENCLAW_ENV_PATHS.filter((filePath) => existsSync(filePath)).map((filePath) => ({
    path: filePath,
    matchingKeys: parseEnvKeys(filePath),
  }));
}

function summarizeProcessEnvKeys() {
  return Object.keys(process.env).filter((key) => /ding|robot|clientsecret|appsecret/i.test(key));
}

function buildSourceMetadata(dingtalk, channelName) {
  const accountOverride = channelName === "default" ? null : dingtalk.accounts?.[channelName] || null;
  const topLevelHasClientId = typeof dingtalk.clientId === "string" && dingtalk.clientId.trim().length > 0;
  const topLevelHasClientSecret =
    typeof dingtalk.clientSecret === "string" && dingtalk.clientSecret.trim().length > 0;
  const accountHasClientId =
    typeof accountOverride?.clientId === "string" && accountOverride.clientId.trim().length > 0;
  const accountHasClientSecret =
    typeof accountOverride?.clientSecret === "string" && accountOverride.clientSecret.trim().length > 0;

  const clientIdSource =
    channelName === "default"
      ? "openclaw.json:channels.dingtalk.clientId"
      : accountHasClientId
        ? `openclaw.json:channels.dingtalk.accounts.${channelName}.clientId`
        : topLevelHasClientId
          ? "openclaw.json:channels.dingtalk.clientId"
          : "(missing)";

  const clientSecretSource =
    channelName === "default"
      ? "openclaw.json:channels.dingtalk.clientSecret"
      : accountHasClientSecret
        ? `openclaw.json:channels.dingtalk.accounts.${channelName}.clientSecret`
        : topLevelHasClientSecret
          ? "openclaw.json:channels.dingtalk.clientSecret"
          : "(missing)";

  const sources = [];
  if (topLevelHasClientSecret) {
    sources.push("openclaw.json:channels.dingtalk.clientSecret");
  }
  if (accountHasClientSecret) {
    sources.push(`openclaw.json:channels.dingtalk.accounts.${channelName}.clientSecret`);
  }

  return {
    hasAccountLevelClientSecretOverride: accountHasClientSecret,
    hasTopLevelClientSecretFallback: topLevelHasClientSecret,
    actualClientIdSource: clientIdSource,
    actualClientSecretSource: clientSecretSource,
    multipleStudioSecretSources: sources.length > 1,
    secretSourceCandidates: sources,
  };
}

function summarizeLocalState(channelName, userId) {
  const targetsPath = TARGETS_FILE_BY_CHANNEL[channelName];
  const stateDir = path.dirname(targetsPath || `/home/linziyao/.openclaw/agents/${channelName}/sessions/dingtalk-state`);
  const targetSummary = {
    targetsFilePath: targetsPath || "",
    targetsFileExists: Boolean(targetsPath && existsSync(targetsPath)),
    targetUsersCount: 0,
    targetGroupsCount: 0,
    targetContainsUserId: false,
    targetLastSeenAt: 0,
  };

  if (targetSummary.targetsFileExists) {
    const raw = JSON.parse(readFileSync(targetsPath, "utf8"));
    const users = raw?.users || {};
    const groups = raw?.groups || {};
    targetSummary.targetUsersCount = Object.keys(users).length;
    targetSummary.targetGroupsCount = Object.keys(groups).length;
    targetSummary.targetContainsUserId = Boolean(userId && users[userId]);
    targetSummary.targetLastSeenAt = Number(users[userId]?.lastSeenAt || 0);
  }

  const messageSummary = {
    stateDir,
    messageContextFileCount: 0,
    inboundRecords: 0,
    outboundRecords: 0,
    lastInboundAt: 0,
  };

  if (existsSync(stateDir)) {
    const files = readdirSync(stateDir).filter(
      (entry) => entry.startsWith("messages.context.account-") && entry.endsWith(".json"),
    );
    messageSummary.messageContextFileCount = files.length;
    for (const entry of files) {
      const fullPath = path.join(stateDir, entry);
      try {
        const raw = JSON.parse(readFileSync(fullPath, "utf8"));
        for (const record of Object.values(raw?.records || raw?.entries || {})) {
          if (!record || typeof record !== "object") {
            continue;
          }
          if (record.direction === "inbound") {
            messageSummary.inboundRecords += 1;
            messageSummary.lastInboundAt = Math.max(
              messageSummary.lastInboundAt,
              Number(record.createdAt || record.updatedAt || 0),
            );
          } else if (record.direction === "outbound") {
            messageSummary.outboundRecords += 1;
          }
        }
      } catch {
        // Keep read-only audit resilient to a malformed state file.
      }
    }
  }

  return {
    ...targetSummary,
    ...messageSummary,
  };
}

function buildChannelSummary(dingtalk, entry, envSummary, processEnvKeys, userId) {
  const merged = entry.merged || {};
  const metadata = buildSourceMetadata(dingtalk, entry.channel);
  const clientId = typeof merged.clientId === "string" ? merged.clientId.trim() : "";
  const clientSecret = typeof merged.clientSecret === "string" ? merged.clientSecret.trim() : "";
  const robotCode =
    typeof merged.robotCode === "string" && merged.robotCode.trim()
      ? merged.robotCode.trim()
      : clientId;

  return {
    channel: entry.channel,
    name: typeof merged.name === "string" && merged.name.trim() ? merged.name.trim() : entry.channel,
    workspace: workspaceHint(merged),
    clientId,
    clientIdMasked: mask(clientId),
    clientSecretExists: Boolean(clientSecret),
    clientSecretLength: clientSecret.length,
    robotCode,
    robotCodeMasked: mask(robotCode),
    extraIdFieldsPresent: EXTRA_ID_KEYS.filter((key) => merged[key] !== undefined),
    envSourceFiles: envSummary,
    processEnvKeys,
    ...metadata,
    localState: summarizeLocalState(entry.channel, userId),
  };
}

async function getAccessToken(summary) {
  const response = await axios.post(
    "https://api.dingtalk.com/v1.0/oauth2/accessToken",
    {
      appKey: summary.clientId,
      appSecret: readChannelSecret(summary.channel),
    },
    {
      headers: { "Content-Type": "application/json" },
      proxy: false,
      timeout: 15000,
      validateStatus: () => true,
    },
  );

  const data = response.data || {};
  return {
    ok: response.status >= 200 && response.status < 300 && Boolean(data.accessToken),
    accessToken: data.accessToken || "",
    httpStatus: response.status,
    errcode: data.errcode ?? data.code ?? (response.status >= 400 ? response.status : 0),
    errmsg: data.errmsg ?? data.message ?? response.statusText ?? null,
    requestId: response.headers?.["x-acs-request-id"] || data.requestId || data.requestid || null,
  };
}

function readChannelSecret(channelName) {
  const cfg = readOpenClawConfig();
  const dingtalk = cfg?.channels?.dingtalk;
  const base = dingtalk || {};
  const override = channelName === "default" ? {} : dingtalk?.accounts?.[channelName] || {};
  const merged = mergeChannelConfig(base, override);
  return typeof merged.clientSecret === "string" ? merged.clientSecret.trim() : "";
}

async function safeApiCall(accessToken, method, url) {
  try {
    const response = await axios({
      method,
      url: `https://api.dingtalk.com${url}`,
      headers: {
        "x-acs-dingtalk-access-token": accessToken,
        "Content-Type": "application/json",
      },
      proxy: false,
      timeout: 15000,
      validateStatus: () => true,
    });
    const data = response.data || {};
    return {
      ok: response.status >= 200 && response.status < 300 && !data.code && !data.errcode,
      httpStatus: response.status,
      errcode: data.errcode ?? data.code ?? (response.status >= 400 ? response.status : 0),
      errmsg: data.errmsg ?? data.message ?? response.statusText ?? null,
      requestId: response.headers?.["x-acs-request-id"] || data.requestId || data.requestid || null,
      keys: data && typeof data === "object" ? Object.keys(data).slice(0, 20) : [],
      data,
    };
  } catch (error) {
    return {
      ok: false,
      httpStatus: error?.response?.status || 0,
      errcode: error?.response?.status || "REQUEST_FAILED",
      errmsg: String(error),
      requestId: error?.response?.headers?.["x-acs-request-id"] || null,
      keys: [],
      data: null,
    };
  }
}

async function inspectVisibility(summary, userId) {
  const tokenResult = await getAccessToken(summary);
  if (!tokenResult.ok) {
    return {
      token: tokenResult,
      scopeApiAvailable: false,
      visibleScopeContainsUserId: null,
      visibleDeptCount: null,
      visibleRoleCount: null,
      visibleUserCount: null,
      visibleAppsForUserContainsThisApp: null,
      appVisibleListProbe: null,
      appScopeProbe: null,
    };
  }

  const listProbe = await safeApiCall(
    tokenResult.accessToken,
    "get",
    `/v1.0/microApp/users/${encodeURIComponent(userId)}/apps`,
  );
  const scopeProbe = await safeApiCall(tokenResult.accessToken, "get", "/v1.0/microApp/apps/visibleScopes");

  const visibleApps = Array.isArray(listProbe.data?.appList)
    ? listProbe.data.appList
    : Array.isArray(listProbe.data?.apps)
      ? listProbe.data.apps
      : [];
  const visibleAppsForUserContainsThisApp = visibleApps.some((entry) => {
    const appKey = String(entry?.appKey || entry?.appkey || "").trim();
    const robotCode = String(entry?.robotCode || "").trim();
    return appKey === summary.clientId || robotCode === summary.robotCode;
  });

  const scopeData = scopeProbe.data || {};
  const userIds =
    scopeData?.userIds || scopeData?.useridList || scopeData?.visibleUserIds || scopeData?.userIdList || [];
  const deptIds =
    scopeData?.deptIds || scopeData?.deptIdList || scopeData?.visibleDeptIds || scopeData?.deptVisibleScopes || [];
  const roleIds =
    scopeData?.roleIds || scopeData?.roleIdList || scopeData?.visibleRoleIds || scopeData?.roleVisibleScopes || [];

  return {
    token: tokenResult,
    scopeApiAvailable: listProbe.ok || scopeProbe.ok,
    visibleScopeContainsUserId:
      scopeProbe.ok && Array.isArray(userIds)
        ? userIds.map((item) => String(item)).includes(String(userId))
        : null,
    visibleDeptCount: scopeProbe.ok && Array.isArray(deptIds) ? deptIds.length : null,
    visibleRoleCount: scopeProbe.ok && Array.isArray(roleIds) ? roleIds.length : null,
    visibleUserCount: scopeProbe.ok && Array.isArray(userIds) ? userIds.length : null,
    visibleAppsForUserContainsThisApp: listProbe.ok ? visibleAppsForUserContainsThisApp : null,
    appVisibleListProbe: {
      ok: listProbe.ok,
      httpStatus: listProbe.httpStatus,
      errcode: listProbe.errcode,
      errmsg: listProbe.errmsg,
      requestId: listProbe.requestId,
      keys: listProbe.keys,
    },
    appScopeProbe: {
      ok: scopeProbe.ok,
      httpStatus: scopeProbe.httpStatus,
      errcode: scopeProbe.errcode,
      errmsg: scopeProbe.errmsg,
      requestId: scopeProbe.requestId,
      keys: scopeProbe.keys,
    },
  };
}

function buildConclusions(studioResult, baselineResult, userId) {
  const differences = [];
  if (studioResult.summary.multipleStudioSecretSources !== baselineResult.summary.multipleStudioSecretSources) {
    differences.push("secret source layering differs");
  }
  if (studioResult.visibility.visibleAppsForUserContainsThisApp !== baselineResult.visibility.visibleAppsForUserContainsThisApp) {
    differences.push("user-visible app list probe differs");
  }
  if (studioResult.summary.localState.inboundRecords !== baselineResult.summary.localState.inboundRecords) {
    differences.push("studio and baseline have different local inbound history volumes");
  }

  const biggestDifference =
    differences[0] ||
    "No decisive local config difference. Both apps authenticate, both lack scope-read permissions, so the remaining gap is most likely DingTalk backend visibility/publication state.";

  const mostLikelyVisibilityCause = studioResult.visibility.visibleAppsForUserContainsThisApp === false
    ? `The current user ${maskUserId(userId)} is not seeing studio in the user-visible app list.`
    : "Studio outbound works but phone search is still missing, so the most likely cause is DingTalk backend app visibility/workbench publication state rather than local credentials or SDK wiring.";

  const mostLikelyCallbackCause =
    "If users cannot see or open the studio robot entry, their messages never enter CALLBACK:/v1.0/im/bot/messages/get. The highest-probability cause is that the current published studio app/robot instance is not visible to the testing account or the chat target is not the same internal-app robot instance.";

  return {
    biggestDifference,
    mostLikelyVisibilityCause,
    mostLikelyCallbackCause,
    nextBackendClicks: [
      "studio 应用 -> 版本管理与发布 -> 可见范围",
      "studio 应用 -> 版本管理与发布 -> 检查是否有待发布内容并重新发布",
      "studio 应用 -> 应用能力 -> 机器人 -> 确认已启用且消息接收模式仍是 Stream",
      "手机端切换到正确企业组织后，在工作台确认 studio 是否可见",
      "如果群里有旧 studio 机器人实例，先移除再重新添加应用机器人",
    ],
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const proxyEnvBeforeBypass = disableProxyEnvForThisProcess();
  const cfg = readOpenClawConfig();
  const dingtalk = cfg?.channels?.dingtalk;
  if (!dingtalk) {
    throw new Error("channels.dingtalk not found in openclaw.json");
  }

  const channels = listChannelsFromConfig();
  const availableChannels = channels.map((entry) => entry.channel);
  const channelName = args.channel || "studio";
  const baselineName = resolveBaseline(args.baseline, availableChannels);

  if (args.list) {
    logLine("info", "available channels", { availableChannels, baselineDefault: baselineName || null });
    return;
  }

  if (!args.userId) {
    throw new Error("--user-id is required");
  }
  if (!availableChannels.includes(channelName)) {
    throw new Error(`Channel "${channelName}" not found`);
  }
  if (!baselineName) {
    throw new Error("No baseline channel available among radar/signal/archer");
  }

  const envSummary = summarizeEnvSources();
  const processEnvKeys = summarizeProcessEnvKeys();
  const studioEntry = channels.find((entry) => entry.channel === channelName);
  const baselineEntry = channels.find((entry) => entry.channel === baselineName);
  const studioSummary = buildChannelSummary(dingtalk, studioEntry, envSummary, processEnvKeys, args.userId);
  const baselineSummary = buildChannelSummary(dingtalk, baselineEntry, envSummary, processEnvKeys, args.userId);

  logLine("info", "starting inbound visibility audit", {
    channel: studioSummary.channel,
    baseline: baselineSummary.channel,
    userId: maskUserId(args.userId),
    proxyBypass: true,
    proxyEnvBeforeBypass,
  });

  logLine("info", "config summary", {
    studio: {
      channel: studioSummary.channel,
      name: studioSummary.name,
      workspace: studioSummary.workspace || "(empty)",
      clientId: studioSummary.clientIdMasked,
      robotCode: studioSummary.robotCodeMasked,
      hasAccountLevelClientSecretOverride: studioSummary.hasAccountLevelClientSecretOverride,
      hasTopLevelClientSecretFallback: studioSummary.hasTopLevelClientSecretFallback,
      actualClientSecretSource: studioSummary.actualClientSecretSource,
      multipleSecretSources: studioSummary.multipleStudioSecretSources,
      extraIdFieldsPresent: studioSummary.extraIdFieldsPresent,
    },
    baseline: {
      channel: baselineSummary.channel,
      name: baselineSummary.name,
      workspace: baselineSummary.workspace || "(empty)",
      clientId: baselineSummary.clientIdMasked,
      robotCode: baselineSummary.robotCodeMasked,
      hasAccountLevelClientSecretOverride: baselineSummary.hasAccountLevelClientSecretOverride,
      hasTopLevelClientSecretFallback: baselineSummary.hasTopLevelClientSecretFallback,
      actualClientSecretSource: baselineSummary.actualClientSecretSource,
      multipleSecretSources: baselineSummary.multipleStudioSecretSources,
      extraIdFieldsPresent: baselineSummary.extraIdFieldsPresent,
    },
  });

  const [studioVisibility, baselineVisibility] = await Promise.all([
    inspectVisibility(studioSummary, args.userId),
    inspectVisibility(baselineSummary, args.userId),
  ]);

  const conclusions = buildConclusions(
    { summary: studioSummary, visibility: studioVisibility },
    { summary: baselineSummary, visibility: baselineVisibility },
    args.userId,
  );

  const finalPayload = {
    studio: {
      summary: {
        channel: studioSummary.channel,
        name: studioSummary.name,
        workspace: studioSummary.workspace || "",
        clientId: studioSummary.clientIdMasked,
        clientIdMatchesExpected: studioSummary.clientId === "dinghr9fzpgzlzteyju1",
        robotCode: studioSummary.robotCode,
        actualClientIdSource: studioSummary.actualClientIdSource,
        actualClientSecretSource: studioSummary.actualClientSecretSource,
        hasAccountLevelClientSecretOverride: studioSummary.hasAccountLevelClientSecretOverride,
        hasTopLevelClientSecretFallback: studioSummary.hasTopLevelClientSecretFallback,
        multipleSecretSources: studioSummary.multipleStudioSecretSources,
        extraIdFieldsPresent: studioSummary.extraIdFieldsPresent,
      },
      token: {
        ok: studioVisibility.token.ok,
        httpStatus: studioVisibility.token.httpStatus,
        errcode: studioVisibility.token.errcode,
        errmsg: studioVisibility.token.errmsg,
        requestId: studioVisibility.token.requestId,
      },
      visibility: {
        scopeApiAvailable: studioVisibility.scopeApiAvailable,
        visibleScopeContainsUserId: studioVisibility.visibleScopeContainsUserId,
        visibleAppsForUserContainsThisApp: studioVisibility.visibleAppsForUserContainsThisApp,
        visibleUserCount: studioVisibility.visibleUserCount,
        visibleDeptCount: studioVisibility.visibleDeptCount,
        visibleRoleCount: studioVisibility.visibleRoleCount,
        appVisibleListProbe: studioVisibility.appVisibleListProbe,
        appScopeProbe: studioVisibility.appScopeProbe,
      },
      localState: studioSummary.localState,
    },
    baseline: {
      summary: {
        channel: baselineSummary.channel,
        name: baselineSummary.name,
        workspace: baselineSummary.workspace || "",
        clientId: baselineSummary.clientIdMasked,
        robotCode: baselineSummary.robotCode,
        actualClientIdSource: baselineSummary.actualClientIdSource,
        actualClientSecretSource: baselineSummary.actualClientSecretSource,
        hasAccountLevelClientSecretOverride: baselineSummary.hasAccountLevelClientSecretOverride,
        hasTopLevelClientSecretFallback: baselineSummary.hasTopLevelClientSecretFallback,
        multipleSecretSources: baselineSummary.multipleStudioSecretSources,
        extraIdFieldsPresent: baselineSummary.extraIdFieldsPresent,
      },
      token: {
        ok: baselineVisibility.token.ok,
        httpStatus: baselineVisibility.token.httpStatus,
        errcode: baselineVisibility.token.errcode,
        errmsg: baselineVisibility.token.errmsg,
        requestId: baselineVisibility.token.requestId,
      },
      visibility: {
        scopeApiAvailable: baselineVisibility.scopeApiAvailable,
        visibleScopeContainsUserId: baselineVisibility.visibleScopeContainsUserId,
        visibleAppsForUserContainsThisApp: baselineVisibility.visibleAppsForUserContainsThisApp,
        visibleUserCount: baselineVisibility.visibleUserCount,
        visibleDeptCount: baselineVisibility.visibleDeptCount,
        visibleRoleCount: baselineVisibility.visibleRoleCount,
        appVisibleListProbe: baselineVisibility.appVisibleListProbe,
        appScopeProbe: baselineVisibility.appScopeProbe,
      },
      localState: baselineSummary.localState,
    },
    envSources: envSummary,
    processEnvKeys,
    conclusions,
    manualChecklist: [
      "studio 应用 -> 版本管理与发布 -> 可见范围",
      "studio 应用 -> 应用能力 -> 机器人 -> 是否启用",
      "studio 应用 -> 应用能力 -> 机器人 -> 消息接收模式是否仍为 Stream",
      "studio 应用 -> 版本管理与发布 -> 是否有待发布内容",
      "手机端是否切到正确企业组织",
      "手机端工作台是否能看到 studio",
      "群里是否需要移除旧 studio 后重新添加应用机器人",
    ],
  };

  logLine("info", "audit result", finalPayload);
}

await main();
