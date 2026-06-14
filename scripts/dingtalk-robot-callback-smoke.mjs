#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { DWClient, TOPIC_ROBOT } from "dingtalk-stream";

const OPENCLAW_CONFIG_PATH = "/home/linziyao/.openclaw/openclaw.json";
const DEFAULT_DURATION_SEC = 300;
const DEFAULT_SUMMARY_EVERY_SEC = 30;
const DEFAULT_PROBE_EVERY_SEC = 30;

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

function parseArgs(argv) {
  const out = {
    channel: "",
    durationSec: DEFAULT_DURATION_SEC,
    summaryEverySec: DEFAULT_SUMMARY_EVERY_SEC,
    probeEverySec: DEFAULT_PROBE_EVERY_SEC,
    list: false,
    sdkDebug: false,
    sdkKeepAlive: true,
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
    } else if (arg === "--probe-every" && next) {
      out.probeEverySec = Number.parseInt(next, 10) || out.probeEverySec;
      i += 1;
    } else if (arg === "--sdk-debug") {
      out.sdkDebug = true;
    } else if (arg === "--no-sdk-debug") {
      out.sdkDebug = false;
    } else if (arg === "--sdk-keepalive") {
      out.sdkKeepAlive = true;
    } else if (arg === "--no-sdk-keepalive") {
      out.sdkKeepAlive = false;
    } else if (arg === "--list") {
      out.list = true;
    }
  }

  if (out.summaryEverySec < 5) {
    out.summaryEverySec = 5;
  }
  if (out.probeEverySec < 5) {
    out.probeEverySec = 5;
  }
  if (out.durationSec < 0) {
    out.durationSec = 0;
  }

  return out;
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

function workspaceHint(value) {
  if (!value || typeof value !== "object") {
    return "";
  }
  if (typeof value.workspace === "string" && value.workspace.trim()) {
    return value.workspace.trim();
  }
  if (typeof value.profile === "string" && value.profile.trim()) {
    return value.profile.trim();
  }
  if (value.profile && typeof value.profile === "object") {
    if (typeof value.profile.name === "string" && value.profile.name.trim()) {
      return value.profile.name.trim();
    }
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

function extractTextPreview(payload) {
  if (!payload || typeof payload !== "object") {
    return "";
  }
  const candidates = [
    payload?.text?.content,
    payload?.content?.text,
    payload?.content,
  ];
  for (const value of candidates) {
    if (typeof value === "string" && value.trim()) {
      return value.replace(/\s+/g, " ").slice(0, 30);
    }
  }
  return "";
}

function createState(startMs) {
  return {
    startMs,
    streamConnected: 0,
    connectFailed: 0,
    robotCallbacksReceived: 0,
    callbacksAcked: 0,
    callbacksAckFailed: 0,
    callbackParseError: 0,
    socketClose: 0,
    socketError: 0,
    probeOk: 0,
    probeFail: 0,
    lastCallbackAt: 0,
    lastCallbackTopic: "",
    lastMessageId: "",
  };
}

async function probeApi(state) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch("https://api.dingtalk.com", {
      method: "GET",
      signal: controller.signal,
    });
    if (res.ok || res.status === 404) {
      state.probeOk += 1;
      return;
    }
    state.probeFail += 1;
    logLine("warn", "probe unexpected status", { status: res.status });
  } catch (err) {
    state.probeFail += 1;
    logLine("warn", "probe failed", { error: String(err) });
  } finally {
    clearTimeout(timeoutId);
  }
}

function printSummary(state, channel) {
  const uptimeSec = Math.max(1, Math.floor((Date.now() - state.startMs) / 1000));
  const silentSec = state.lastCallbackAt > 0 ? Math.floor((Date.now() - state.lastCallbackAt) / 1000) : null;
  logLine("info", "summary", {
    channel: channel.channel,
    clientId: mask(channel.clientId),
    streamConnected: state.streamConnected,
    robotCallbacksReceived: state.robotCallbacksReceived,
    callbacksAcked: state.callbacksAcked,
    callbacksAckFailed: state.callbacksAckFailed,
    callbackParseError: state.callbackParseError,
    socketClose: state.socketClose,
    socketError: state.socketError,
    probeOk: state.probeOk,
    probeFail: state.probeFail,
    uptimeSec,
    silentSec,
    lastTopic: state.lastCallbackTopic || null,
    lastMessageId: state.lastMessageId ? mask(state.lastMessageId) : null,
  });
}

function printFinalConclusion(state, channel) {
  let conclusion = "stream connected but no robot callback observed";
  if (state.streamConnected === 0) {
    conclusion = "stream did not connect";
  } else if (state.robotCallbacksReceived > 0 && state.callbacksAckFailed === 0) {
    conclusion = "robot callback received and acked";
  } else if (state.robotCallbacksReceived > 0 && state.callbacksAckFailed > 0) {
    conclusion = "robot callback received but ack failed at least once";
  }

  logLine("info", "final conclusion", {
    channel: channel.channel,
    clientId: mask(channel.clientId),
    topic: TOPIC_ROBOT,
    conclusion,
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const channels = listChannelsFromConfig();

  if (args.list) {
    for (const entry of channels) {
      console.log(
        JSON.stringify({
          channel: entry.channel,
          name: entry.name,
          clientId: mask(entry.clientId),
          hasClientSecret: Boolean(entry.clientSecret),
          robotCode: entry.robotCode ? mask(entry.robotCode) : "(missing)",
          workspace: entry.workspace || "",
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
    keepAlive: args.sdkKeepAlive,
    debug: args.sdkDebug,
  });

  logLine("info", "starting robot callback smoke", {
    channel: channel.channel,
    name: channel.name,
    clientId: mask(channel.clientId),
    robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
    workspace: channel.workspace || "",
    durationSec: args.durationSec,
    summaryEverySec: args.summaryEverySec,
    probeEverySec: args.probeEverySec,
    topic: TOPIC_ROBOT,
    availableChannels: availableChannels.map((entry) => entry.channel),
  });

  let observedSocket = null;
  const bindSocketEvents = () => {
    const socket = client.socket;
    if (!socket || socket === observedSocket) {
      return;
    }
    observedSocket = socket;
    socket.on("close", (code, reason) => {
      state.socketClose += 1;
      logLine("warn", "ws close", {
        channel: channel.channel,
        code,
        reason: typeof reason === "string" ? reason : String(reason || ""),
      });
    });
    socket.on("error", (err) => {
      state.socketError += 1;
      logLine("warn", "ws error", {
        channel: channel.channel,
        error: String(err),
      });
    });
  };

  client.registerCallbackListener(TOPIC_ROBOT, async (res) => {
    state.robotCallbacksReceived += 1;
    state.lastCallbackAt = Date.now();
    state.lastCallbackTopic = res?.headers?.topic || TOPIC_ROBOT;

    const streamMessageId = res?.headers?.messageId ? String(res.headers.messageId) : "";
    if (streamMessageId) {
      state.lastMessageId = streamMessageId;
    }

    let payload = null;
    try {
      payload = JSON.parse(res?.data || "{}");
    } catch {
      state.callbackParseError += 1;
    }

    logLine("info", "robot callback received", {
      channel: channel.channel,
      clientId: mask(channel.clientId),
      topic: state.lastCallbackTopic,
      messageId: payload?.msgId || streamMessageId || null,
      conversationType: payload?.conversationType || null,
      hasSenderStaffId: Boolean(payload?.senderStaffId),
      hasSenderId: Boolean(payload?.senderId),
      textPreview: extractTextPreview(payload) || null,
      payloadKeys: safeKeys(payload),
      headerKeys: safeKeys(res?.headers),
    });

    if (!streamMessageId) {
      state.callbacksAckFailed += 1;
      logLine("warn", "callback missing stream message id", {
        channel: channel.channel,
        headerKeys: safeKeys(res?.headers),
      });
      return;
    }

    try {
      client.socketCallBackResponse(streamMessageId, { success: true });
      state.callbacksAcked += 1;
    } catch (err) {
      state.callbacksAckFailed += 1;
      logLine("warn", "callback ack failed", {
        channel: channel.channel,
        streamMessageId: mask(streamMessageId),
        error: String(err),
      });
    }
  });

  const bindTimer = setInterval(bindSocketEvents, 1000);
  const summaryTimer = setInterval(() => printSummary(state, channel), args.summaryEverySec * 1000);
  const probeTimer = setInterval(() => {
    void probeApi(state);
  }, args.probeEverySec * 1000);

  let ended = false;
  const shutdown = async (reason) => {
    if (ended) {
      return;
    }
    ended = true;
    clearInterval(bindTimer);
    clearInterval(summaryTimer);
    clearInterval(probeTimer);
    try {
      client.disconnect();
    } catch (err) {
      logLine("warn", "disconnect failed", { channel: channel.channel, error: String(err) });
    }
    printSummary(state, channel);
    printFinalConclusion(state, channel);
    logLine("info", "shutdown", { channel: channel.channel, reason });
    process.exit(state.streamConnected > 0 ? 0 : 1);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  try {
    await client.connect();
    state.streamConnected += 1;
    bindSocketEvents();
    logLine("info", "stream connected", {
      channel: channel.channel,
      clientId: mask(channel.clientId),
      topic: TOPIC_ROBOT,
    });
  } catch (err) {
    state.connectFailed += 1;
    logLine("error", "stream connect failed", {
      channel: channel.channel,
      clientId: mask(channel.clientId),
      error: String(err),
    });
    await shutdown("connect-failed");
    return;
  }

  await probeApi(state);

  if (args.durationSec > 0) {
    setTimeout(() => {
      void shutdown("duration-reached");
    }, args.durationSec * 1000);
  }
}

void main();
