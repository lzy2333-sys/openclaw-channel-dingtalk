#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { DWClient, EventAck } from "dingtalk-stream";

const OPENCLAW_CONFIG_PATH = "/home/linziyao/.openclaw/openclaw.json";
const SDK_PACKAGE_PATH = "/home/linziyao/.openclaw/extensions/dingtalk-src/node_modules/dingtalk-stream/package.json";
const DEFAULT_DURATION_SEC = 600;
const DEFAULT_SUMMARY_EVERY_SEC = 10;
const REGISTER_TIMEOUT_SEC = 60;
const PROXY_ENV_KEYS = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "all_proxy",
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

function parseBooleanLike(value, fallback) {
  if (value === undefined) {
    return fallback;
  }
  const normalized = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "y", "on"].includes(normalized)) {
    return true;
  }
  if (["0", "false", "no", "n", "off"].includes(normalized)) {
    return false;
  }
  return fallback;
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
      out.debugSdk = parseBooleanLike(next, out.debugSdk);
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

function safeKeys(input, limit = 20) {
  if (!input || typeof input !== "object") {
    return [];
  }
  return Object.keys(input).slice(0, limit);
}

function createState(startMs) {
  return {
    startMs,
    endpointFetchedCount: 0,
    endpointFetchErrorCount: 0,
    socketConnectAttemptCount: 0,
    socketConnectErrorCount: 0,
    websocketOpenCount: 0,
    systemConnectedCount: 0,
    systemRegisteredCount: 0,
    systemKeepaliveCount: 0,
    systemDisconnectCount: 0,
    socketCloseCount: 0,
    socketErrorCount: 0,
    reconnectSignals: 0,
    eventCallbacksReceived: 0,
    lastEventTopic: "",
    lastMessageId: "",
    lastSystemTopic: "",
    lastEventAt: 0,
    lastSocketCloseReason: "",
    registeredObservedAt: 0,
    warnedNotRegistered: false,
    loggedConnectedTrue: false,
  };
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

function printSummary(state, channel, client, sdkMeta) {
  const uptimeSec = Math.max(1, Math.floor((Date.now() - state.startMs) / 1000));
  const silentSec = state.lastEventAt > 0 ? Math.floor((Date.now() - state.lastEventAt) / 1000) : null;
  logLine("info", "summary", {
    channel: channel.channel,
    name: channel.name,
    clientId: mask(channel.clientId),
    robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
    sdk: `${sdkMeta.name}@${sdkMeta.version}`,
    subscriptions: ["EVENT:*"],
    connected: Boolean(client.connected),
    registered: Boolean(client.registered),
    uptimeSec,
    endpointFetchedCount: state.endpointFetchedCount,
    endpointFetchErrorCount: state.endpointFetchErrorCount,
    socketConnectAttemptCount: state.socketConnectAttemptCount,
    socketConnectErrorCount: state.socketConnectErrorCount,
    websocketOpenCount: state.websocketOpenCount,
    systemConnectedCount: state.systemConnectedCount,
    systemRegisteredCount: state.systemRegisteredCount,
    systemKeepaliveCount: state.systemKeepaliveCount,
    systemDisconnectCount: state.systemDisconnectCount,
    socketCloseCount: state.socketCloseCount,
    socketErrorCount: state.socketErrorCount,
    reconnectSignals: state.reconnectSignals,
    eventCallbacksReceived: state.eventCallbacksReceived,
    lastEventTopic: state.lastEventTopic || null,
    lastMessageId: state.lastMessageId ? mask(state.lastMessageId) : null,
    silentSec,
  });
}

function printFinalConclusion(state, channel, client) {
  let conclusion = "stream opened but not registered";
  if (client.registered || state.systemRegisteredCount > 0) {
    conclusion = "registered and ready for DingTalk backend verification";
  } else if (state.websocketOpenCount === 0) {
    conclusion = "stream did not open";
  }

  logLine("info", "final conclusion", {
    channel: channel.channel,
    name: channel.name,
    clientId: mask(channel.clientId),
    robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
    connected: Boolean(client.connected),
    registered: Boolean(client.registered),
    systemConnectedCount: state.systemConnectedCount,
    systemRegisteredCount: state.systemRegisteredCount,
    eventCallbacksReceived: state.eventCallbacksReceived,
    conclusion,
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const channels = listChannelsFromConfig();
  const sdkMeta = readSdkPackageMeta();
  const proxyEnvBeforeBypass = disableProxyEnvForThisProcess();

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
      const result = await originalSocketConnect();
      return result;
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

  const originalOnSystem = client.onSystem.bind(client);
  client.onSystem = (downstream) => {
    const systemTopic = String(downstream?.headers?.topic || "");
    state.lastSystemTopic = systemTopic;
    state.lastEventAt = Date.now();
    if (systemTopic === "CONNECTED") {
      state.systemConnectedCount += 1;
      logLine("info", "SYSTEM CONNECTED", {
        channel: channel.channel,
        clientId: mask(channel.clientId),
        connected: Boolean(client.connected),
        registered: Boolean(client.registered),
      });
    } else if (systemTopic === "REGISTERED") {
      state.systemRegisteredCount += 1;
      state.registeredObservedAt = Date.now();
      logLine("info", "SYSTEM REGISTERED", {
        channel: channel.channel,
        clientId: mask(channel.clientId),
        connected: true,
        registered: true,
      });
    } else if (systemTopic === "KEEPALIVE") {
      state.systemKeepaliveCount += 1;
    } else if (systemTopic === "disconnect") {
      state.systemDisconnectCount += 1;
      logLine("warn", "SYSTEM disconnect", {
        channel: channel.channel,
        clientId: mask(channel.clientId),
      });
    }
    return originalOnSystem(downstream);
  };

  const originalOnDownStream = client.onDownStream.bind(client);
  client.onDownStream = (data) => {
    try {
      const parsed = JSON.parse(data);
      if (parsed?.type === "SYSTEM") {
        const topic = String(parsed?.headers?.topic || "");
        if (topic === "CONNECTED" || topic === "REGISTERED" || topic === "KEEPALIVE" || topic === "disconnect") {
          state.lastEventAt = Date.now();
        }
      }
    } catch {
      // ignore malformed diagnostics; let SDK handle actual parsing/error paths
    }
    return originalOnDownStream(data);
  };

  logLine("info", "starting official event stream smoke", {
    channel: channel.channel,
    name: channel.name,
    clientId: mask(channel.clientId),
    robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
    sdk: `${sdkMeta.name}@${sdkMeta.version}`,
    durationSec: args.durationSec,
    summaryEverySec: args.summaryEverySec,
    debugSdk: args.debugSdk,
    subscriptions: ["EVENT:*"],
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
      state.loggedConnectedTrue = true;
      logLine("info", "websocket open", {
        channel: channel.channel,
        clientId: mask(channel.clientId),
        connected: Boolean(client.connected),
        registered: Boolean(client.registered),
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
        registered: Boolean(client.registered),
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
      state.websocketOpenCount += 1;
      logLine("info", "client.connected became true", {
        channel: channel.channel,
        clientId: mask(channel.clientId),
        connected: true,
        registered: Boolean(client.registered),
      });
    }
  }, 500);

  client.registerAllEventListener((message) => {
    state.eventCallbacksReceived += 1;
    state.lastEventAt = Date.now();
    state.lastEventTopic = String(message?.headers?.topic || message?.headers?.eventType || "(unknown)");
    state.lastMessageId = String(message?.headers?.messageId || "");

    logLine("info", "EVENT callback received", {
      channel: channel.channel,
      name: channel.name,
      clientId: mask(channel.clientId),
      robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
      topic: state.lastEventTopic,
      messageId: state.lastMessageId ? mask(state.lastMessageId) : null,
      headerKeys: safeKeys(message?.headers),
    });

    return { status: EventAck.SUCCESS };
  });

  const socketBindTimer = setInterval(bindSocketEvents, 500);
  const summaryTimer = setInterval(() => printSummary(state, channel, client, sdkMeta), args.summaryEverySec * 1000);
  const registerGuardTimer = setTimeout(() => {
    if (!client.registered && state.systemRegisteredCount === 0) {
      state.warnedNotRegistered = true;
      logLine("error", "Stream opened but not registered; do not click DingTalk backend verification yet.", {
        channel: channel.channel,
        name: channel.name,
        clientId: mask(channel.clientId),
        robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
        connected: Boolean(client.connected),
        registered: Boolean(client.registered),
        systemConnectedCount: state.systemConnectedCount,
        systemRegisteredCount: state.systemRegisteredCount,
      });
    }
  }, REGISTER_TIMEOUT_SEC * 1000);

  let ended = false;
  const shutdown = async (reason) => {
    if (ended) {
      return;
    }
    ended = true;
    shuttingDown = true;
    clearInterval(socketBindTimer);
    clearInterval(stateWatchTimer);
    clearInterval(summaryTimer);
    clearTimeout(registerGuardTimer);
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
    process.exit(client.registered || state.systemRegisteredCount > 0 ? 0 : 1);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  try {
    await client.connect();
    bindSocketEvents();
    logLine("info", "connect() returned", {
      channel: channel.channel,
      clientId: mask(channel.clientId),
      connected: Boolean(client.connected),
      registered: Boolean(client.registered),
      subscriptions: ["EVENT:*"],
    });
  } catch (err) {
    logLine("error", "connect() threw", {
      channel: channel.channel,
      clientId: mask(channel.clientId),
      error: String(err),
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
