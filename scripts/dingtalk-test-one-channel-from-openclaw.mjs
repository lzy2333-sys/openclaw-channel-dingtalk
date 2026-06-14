#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { DWClient, TOPIC_ROBOT } from "dingtalk-stream";

const OPENCLAW_CONFIG_PATH = "/home/linziyao/.openclaw/openclaw.json";
const SDK_PACKAGE_PATH = "/home/linziyao/.openclaw/extensions/dingtalk-src/node_modules/dingtalk-stream/package.json";
const DEFAULT_DURATION_SEC = 180;
const DEFAULT_SUMMARY_EVERY_SEC = 10;
const CALLBACK_TIMEOUT_SEC = 60;
const PROXY_ENV_KEYS = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
];
const STREAM_PROCESS_HINTS = [
  "dingtalk-test-one-channel-from-openclaw.mjs",
  "dingtalk-robot-callback-official-smoke.mjs",
  "dingtalk-robot-callback-smoke.mjs",
  "dingtalk-stream-monitor.mjs",
  "openclaw gateway",
];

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

function safeKeys(input, limit = 20) {
  if (!input || typeof input !== "object") {
    return [];
  }
  return Object.keys(input).slice(0, limit);
}

function parseArgs(argv) {
  const out = {
    channel: "",
    durationSec: DEFAULT_DURATION_SEC,
    summaryEverySec: DEFAULT_SUMMARY_EVERY_SEC,
    debugSdk: false,
    list: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = argv[i + 1];
    if (arg === "--channel" && next) {
      out.channel = String(next).trim();
      i += 1;
    } else if (arg === "--duration" && next) {
      out.durationSec = Number.parseInt(next, 10) || out.durationSec;
      i += 1;
    } else if (arg === "--summary-every" && next) {
      out.summaryEverySec = Number.parseInt(next, 10) || out.summaryEverySec;
      i += 1;
    } else if (arg === "--debug-sdk" && next) {
      out.debugSdk = ["1", "true", "yes", "on"].includes(String(next).trim().toLowerCase());
      i += 1;
    } else if (arg === "--list") {
      out.list = true;
    }
  }

  if (out.summaryEverySec < 5) {
    out.summaryEverySec = 5;
  }
  if (out.durationSec < 0) {
    out.durationSec = 0;
  }
  return out;
}

function readOpenClawConfig() {
  return JSON.parse(readFileSync(OPENCLAW_CONFIG_PATH, "utf8"));
}

function readSdkPackageMeta() {
  const pkg = JSON.parse(readFileSync(SDK_PACKAGE_PATH, "utf8"));
  return {
    name: String(pkg.name || "dingtalk-stream"),
    version: String(pkg.version || "unknown"),
  };
}

function disableProxyEnvForThisProcess() {
  const summary = {};
  for (const key of PROXY_ENV_KEYS) {
    summary[key] = process.env[key] ? "set" : "unset";
    delete process.env[key];
  }
  return summary;
}

function mergeChannelConfig(base, override) {
  const { accounts: _ignoredAccounts, ...baseRest } = base || {};
  return {
    ...baseRest,
    ...(override || {}),
  };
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

function listChannelsFromConfig() {
  const cfg = readOpenClawConfig();
  const dingtalk = cfg?.channels?.dingtalk;
  if (!dingtalk || typeof dingtalk !== "object") {
    return [];
  }

  const channels = [];
  channels.push({
    channel: "default",
    name: typeof dingtalk.name === "string" && dingtalk.name.trim() ? dingtalk.name.trim() : "default",
    clientId: typeof dingtalk.clientId === "string" ? dingtalk.clientId.trim() : "",
    clientSecret: typeof dingtalk.clientSecret === "string" ? dingtalk.clientSecret.trim() : "",
    robotCode:
      typeof dingtalk.robotCode === "string" && dingtalk.robotCode.trim()
        ? dingtalk.robotCode.trim()
        : (typeof dingtalk.clientId === "string" ? dingtalk.clientId.trim() : ""),
    workspace: workspaceHint(dingtalk),
  });

  for (const [key, value] of Object.entries(dingtalk.accounts || {})) {
    if (key === "default") {
      continue;
    }
    const merged = mergeChannelConfig(dingtalk, value);
    channels.push({
      channel: key,
      name: typeof merged.name === "string" && merged.name.trim() ? merged.name.trim() : key,
      clientId: typeof merged.clientId === "string" ? merged.clientId.trim() : "",
      clientSecret: typeof merged.clientSecret === "string" ? merged.clientSecret.trim() : "",
      robotCode:
        typeof merged.robotCode === "string" && merged.robotCode.trim()
          ? merged.robotCode.trim()
          : (typeof merged.clientId === "string" ? merged.clientId.trim() : ""),
      workspace: workspaceHint(merged),
    });
  }

  return channels;
}

function resolveChannel(channelName) {
  const channels = listChannelsFromConfig();
  const matched = channels.find((entry) => entry.channel === channelName);
  if (!matched) {
    const err = new Error(`Channel "${channelName}" not found`);
    err.availableChannels = channels.map((entry) => entry.channel);
    throw err;
  }
  return { channel: matched, availableChannels: channels };
}

function formatSafeErrorDetails(err) {
  const status = err?.response?.status;
  const data = err?.response?.data;
  const code = typeof data?.code === "string" ? data.code : undefined;
  const message = typeof data?.message === "string" ? data.message : undefined;
  const responseDataType = data === null ? "null" : Array.isArray(data) ? "array" : typeof data;
  const bodySnippet =
    typeof data === "string"
      ? data.slice(0, 200)
      : (!code && !message && data && typeof data === "object" ? JSON.stringify(data).slice(0, 200) : undefined);
  return {
    error: String(err),
    ...(status ? { status } : {}),
    ...(code ? { code } : {}),
    ...(message ? { message } : {}),
    ...(status ? { responseDataType } : {}),
    ...(bodySnippet ? { bodySnippet } : {}),
  };
}

function detectOtherStreamProcesses() {
  try {
    const raw = execFileSync("ps", ["-eo", "pid=,args="], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    const currentPid = process.pid;
    return raw
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const match = line.match(/^(\d+)\s+(.*)$/);
        return match ? { pid: Number.parseInt(match[1], 10), args: match[2] } : null;
      })
      .filter(Boolean)
      .filter((entry) => entry.pid !== currentPid)
      .filter((entry) => STREAM_PROCESS_HINTS.some((hint) => entry.args.includes(hint)))
      .slice(0, 8);
  } catch {
    return [];
  }
}

function createState(startMs) {
  return {
    startMs,
    endpointFetchedCount: 0,
    endpointFetchErrorCount: 0,
    socketConnectAttemptCount: 0,
    socketConnectErrorCount: 0,
    websocketOpenCount: 0,
    socketCloseCount: 0,
    socketErrorCount: 0,
    reconnectSignals: 0,
    connectReturnedCount: 0,
    callbackReceived: 0,
    callbackAcked: 0,
    callbackAckFailed: 0,
    callbackParseError: 0,
    lastTopic: "",
    lastMessageId: "",
    rawCallbackKeys: [],
    rawHeaderKeys: [],
    lastEventAt: 0,
    warnedNoCallback: false,
    loggedConnectedTrue: false,
    lastSocketCloseReason: "",
  };
}

function printSummary(state, channel, client, sdkMeta) {
  const uptimeSec = Math.max(1, Math.floor((Date.now() - state.startMs) / 1000));
  const silentSec = state.lastEventAt > 0 ? Math.floor((Date.now() - state.lastEventAt) / 1000) : null;
  logLine("info", "summary", {
    channel: channel.channel,
    name: channel.name,
    clientId: mask(channel.clientId),
    robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
    sdk: `${sdkMeta.name}@${sdkMeta.version}`,
    getEndpointSucceeded: state.endpointFetchedCount > 0,
    websocketOpen: state.websocketOpenCount > 0,
    connected: Boolean(client.connected),
    registered: client.registered === undefined ? null : Boolean(client.registered),
    callbackTopic: TOPIC_ROBOT,
    connectReturnedCount: state.connectReturnedCount,
    callbackReceived: state.callbackReceived,
    callbackAcked: state.callbackAcked,
    callbackAckFailed: state.callbackAckFailed,
    callbackParseError: state.callbackParseError,
    lastTopic: state.lastTopic || null,
    lastMessageId: state.lastMessageId ? mask(state.lastMessageId) : null,
    rawCallbackKeys: state.rawCallbackKeys,
    rawHeaderKeys: state.rawHeaderKeys,
    uptimeSec,
    silentSec,
  });
}

function printFinalConclusion(state, channel, client) {
  let conclusion = "callback not observed yet";
  if (state.callbackReceived > 0 && state.callbackAckFailed === 0) {
    conclusion = "robot callback received and acked";
  } else if (state.callbackReceived > 0 && state.callbackAckFailed > 0) {
    conclusion = "robot callback received but ack failed at least once";
  } else if (state.endpointFetchedCount === 0) {
    conclusion = "getEndpoint did not succeed";
  } else if (state.websocketOpenCount === 0) {
    conclusion = "websocket did not open";
  }

  logLine("info", "final conclusion", {
    channel: channel.channel,
    name: channel.name,
    clientId: mask(channel.clientId),
    robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
    connected: Boolean(client.connected),
    registered: client.registered === undefined ? null : Boolean(client.registered),
    callbackReceived: state.callbackReceived,
    callbackAcked: state.callbackAcked,
    callbackAckFailed: state.callbackAckFailed,
    callbackParseError: state.callbackParseError,
    conclusion,
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sdkMeta = readSdkPackageMeta();
  const proxyEnvBeforeBypass = disableProxyEnvForThisProcess();
  const channels = listChannelsFromConfig();

  if (args.list) {
    for (const entry of channels) {
      console.log(
        JSON.stringify({
          channel: entry.channel,
          name: entry.name,
          clientId: mask(entry.clientId),
          robotCode: entry.robotCode ? mask(entry.robotCode) : "(missing)",
          hasClientSecret: Boolean(entry.clientSecret),
          workspace: entry.workspace,
        }),
      );
    }
    return;
  }

  if (!args.channel) {
    console.error("Missing --channel. Available channels:");
    for (const entry of channels) {
      console.error(`- ${entry.channel}`);
    }
    process.exit(1);
  }

  const { channel, availableChannels } = resolveChannel(args.channel);
  if (!channel.clientId || !channel.clientSecret) {
    console.error(`Channel "${channel.channel}" is missing clientId or clientSecret`);
    process.exit(1);
  }

  const state = createState(Date.now());
  const client = new DWClient({
    clientId: channel.clientId,
    clientSecret: channel.clientSecret,
    keepAlive: true,
    debug: args.debugSdk,
  });

  const competingProcesses = detectOtherStreamProcesses();
  if (competingProcesses.length > 0) {
    logLine("warn", "Other DingTalk Stream processes were detected. Close them before testing this clientId if callback stays at 0.", {
      channel: channel.channel,
      processes: competingProcesses.map((entry) => ({
        pid: entry.pid,
        args: entry.args.slice(0, 200),
      })),
    });
  }

  const originalGetEndpoint = client.getEndpoint.bind(client);
  client.getEndpoint = async () => {
    try {
      const result = await originalGetEndpoint();
      state.endpointFetchedCount += 1;
      logLine("info", "getEndpoint succeeded", {
        channel: channel.channel,
        clientId: mask(channel.clientId),
      });
      return result;
    } catch (err) {
      state.endpointFetchErrorCount += 1;
      logLine("error", "getEndpoint failed", {
        channel: channel.channel,
        clientId: mask(channel.clientId),
        ...formatSafeErrorDetails(err),
      });
      throw err;
    }
  };

  const originalSocketConnect = client._connect.bind(client);
  client._connect = async () => {
    state.socketConnectAttemptCount += 1;
    try {
      return await originalSocketConnect();
    } catch (err) {
      state.socketConnectErrorCount += 1;
      logLine("error", "_connect failed", {
        channel: channel.channel,
        clientId: mask(channel.clientId),
        ...formatSafeErrorDetails(err),
      });
      throw err;
    }
  };

  logLine("info", "starting openclaw single-channel callback test", {
    channel: channel.channel,
    name: channel.name,
    clientId: mask(channel.clientId),
    robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
    sdk: `${sdkMeta.name}@${sdkMeta.version}`,
    durationSec: args.durationSec,
    summaryEverySec: args.summaryEverySec,
    debugSdk: args.debugSdk,
    callbackTopic: TOPIC_ROBOT,
    subscriptions: [`CALLBACK:${TOPIC_ROBOT}`],
    proxyBypass: true,
    proxyEnvBeforeBypass,
    availableChannels: availableChannels.map((entry) => entry.channel),
  });

  let observedSocket = null;
  let shuttingDown = false;
  const bindSocketEvents = () => {
    const socket = client.socket;
    if (!socket || socket === observedSocket) {
      return;
    }
    observedSocket = socket;
    socket.on("open", () => {
      state.websocketOpenCount += 1;
      logLine("info", "websocket open", {
        channel: channel.channel,
        clientId: mask(channel.clientId),
        connected: Boolean(client.connected),
        registered: client.registered === undefined ? null : Boolean(client.registered),
      });
    });
    socket.on("close", (code, reason) => {
      state.socketCloseCount += 1;
      if (!shuttingDown) {
        state.reconnectSignals += 1;
      }
      state.lastSocketCloseReason = typeof reason === "string" ? reason : String(reason || "");
      logLine("warn", "socket close", {
        channel: channel.channel,
        code,
        reason: state.lastSocketCloseReason || "",
        connected: Boolean(client.connected),
        registered: client.registered === undefined ? null : Boolean(client.registered),
      });
    });
    socket.on("error", (err) => {
      state.socketErrorCount += 1;
      logLine("warn", "socket error", {
        channel: channel.channel,
        error: String(err),
      });
    });
  };

  const stateWatchTimer = setInterval(() => {
    bindSocketEvents();
    if (client.connected && !state.loggedConnectedTrue) {
      state.loggedConnectedTrue = true;
      if (state.websocketOpenCount === 0) {
        state.websocketOpenCount += 1;
      }
      logLine("info", "client.connected became true", {
        channel: channel.channel,
        clientId: mask(channel.clientId),
        connected: true,
        registered: client.registered === undefined ? null : Boolean(client.registered),
      });
    }
  }, 500);

  client.registerCallbackListener(TOPIC_ROBOT, async (message) => {
    state.callbackReceived += 1;
    state.lastEventAt = Date.now();
    state.lastTopic = String(message?.headers?.topic || TOPIC_ROBOT);
    state.lastMessageId = String(message?.headers?.messageId || "");
    state.rawHeaderKeys = safeKeys(message?.headers);

    try {
      const parsed = JSON.parse(message?.data || "{}");
      state.rawCallbackKeys = safeKeys(parsed);
    } catch {
      state.callbackParseError += 1;
      state.rawCallbackKeys = [];
    }

    logLine("info", "robot callback received", {
      channel: channel.channel,
      name: channel.name,
      clientId: mask(channel.clientId),
      robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
      topic: state.lastTopic,
      messageId: state.lastMessageId ? mask(state.lastMessageId) : null,
      rawCallbackKeys: state.rawCallbackKeys,
      rawHeaderKeys: state.rawHeaderKeys,
    });

    const streamMessageId = message?.headers?.messageId ? String(message.headers.messageId) : "";
    if (!streamMessageId) {
      state.callbackAckFailed += 1;
      logLine("warn", "callback ack skipped due to missing messageId", {
        channel: channel.channel,
        topic: state.lastTopic || TOPIC_ROBOT,
      });
      return;
    }

    try {
      client.socketCallBackResponse(streamMessageId, { success: true });
      state.callbackAcked += 1;
    } catch (err) {
      state.callbackAckFailed += 1;
      logLine("warn", "callback ack failed", {
        channel: channel.channel,
        topic: state.lastTopic || TOPIC_ROBOT,
        messageId: mask(streamMessageId),
        errorType: err?.name || typeof err,
        error: String(err),
      });
    }
  });

  const socketBindTimer = setInterval(bindSocketEvents, 500);
  const summaryTimer = setInterval(() => printSummary(state, channel, client, sdkMeta), args.summaryEverySec * 1000);
  const callbackGuardTimer = setTimeout(() => {
    if (state.callbackReceived === 0) {
      state.warnedNoCallback = true;
      logLine("warn", "No robot callback received within 60 seconds. Check these items before retrying:", {
        channel: channel.channel,
        checklist: [
          "先关闭其他 DingTalk Stream 进程，再重试当前 clientId",
          "钉钉后台：应用能力 -> 机器人 是否保存",
          "钉钉后台：版本管理与发布 是否已发布",
          "钉钉后台：应用可见范围是否包含当前测试账号",
          "手机端聊天对象是否就是这个企业内部应用机器人",
          "群聊是否真正 @ 该机器人",
          "群里添加的是应用机器人，不是普通群 webhook 机器人",
          "是否需要把机器人从群里移除后重新添加",
          "是否需要在手机端重新搜索并打开该应用机器人私聊窗口",
        ],
      });
    }
  }, CALLBACK_TIMEOUT_SEC * 1000);

  let ended = false;
  const shutdown = async (reason) => {
    if (ended) {
      return;
    }
    ended = true;
    shuttingDown = true;
    clearInterval(stateWatchTimer);
    clearInterval(socketBindTimer);
    clearInterval(summaryTimer);
    clearTimeout(callbackGuardTimer);
    printSummary(state, channel, client, sdkMeta);
    printFinalConclusion(state, channel, client);
    try {
      client.disconnect();
    } catch (err) {
      logLine("warn", "disconnect failed", {
        channel: channel.channel,
        error: String(err),
      });
    }
    logLine("info", "shutdown", {
      channel: channel.channel,
      reason,
    });
    process.exit(state.callbackReceived > 0 && state.callbackAckFailed === 0 ? 0 : 1);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  try {
    await client.connect();
    state.connectReturnedCount += 1;
    bindSocketEvents();
    logLine("info", "connect() returned", {
      channel: channel.channel,
      clientId: mask(channel.clientId),
      connected: Boolean(client.connected),
      registered: client.registered === undefined ? null : Boolean(client.registered),
      callbackTopic: TOPIC_ROBOT,
      subscriptions: [`CALLBACK:${TOPIC_ROBOT}`],
    });
  } catch (err) {
    logLine("error", "connect() threw", {
      channel: channel.channel,
      clientId: mask(channel.clientId),
      ...formatSafeErrorDetails(err),
    });
    await shutdown("connect-failed");
    return;
  }

  if (args.durationSec > 0) {
    setTimeout(() => {
      void shutdown("duration-reached");
    }, args.durationSec * 1000);
  }
}

void main();
