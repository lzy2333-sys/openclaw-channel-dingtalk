#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { DWClient, TOPIC_CARD, TOPIC_ROBOT } from "dingtalk-stream";

const OPENCLAW_CONFIG_PATH = "/home/linziyao/.openclaw/openclaw.json";
const DEFAULT_DURATION_SEC = 600;
const DEFAULT_SUMMARY_EVERY_SEC = 30;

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
    sdkDebug: false,
    sdkKeepAlive: true,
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
    streamConnected: 0,
    streamDisconnected: 0,
    socketError: 0,
    reconnectSignals: 0,
    eventCallbacksReceived: 0,
    callbackMessagesReceived: 0,
    callbackAcked: 0,
    callbackAckFailed: 0,
    eventAcked: 0,
    eventAckFailed: 0,
    lastEventTopic: "",
    lastMessageId: "",
    lastEventAt: 0,
    lastCallbackTopic: "",
    lastDisconnectReason: "",
  };
}

function printSummary(state, channel, client) {
  const uptimeSec = Math.max(1, Math.floor((Date.now() - state.startMs) / 1000));
  const silentSec = state.lastEventAt > 0 ? Math.floor((Date.now() - state.lastEventAt) / 1000) : null;
  logLine("info", "summary", {
    channel: channel.channel,
    name: channel.name,
    clientId: mask(channel.clientId),
    robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
    streamConnected: state.streamConnected,
    streamDisconnected: state.streamDisconnected,
    socketError: state.socketError,
    reconnectSignals: state.reconnectSignals,
    uptimeSec,
    eventCallbacksReceived: state.eventCallbacksReceived,
    callbackMessagesReceived: state.callbackMessagesReceived,
    lastEventTopic: state.lastEventTopic || null,
    lastMessageId: state.lastMessageId ? mask(state.lastMessageId) : null,
    silentSec,
  });
}

function printFinalConclusion(state, channel, client) {
  let conclusion = "stream connected and waiting for DingTalk event-subscription verification traffic";
  if (state.eventCallbacksReceived > 0) {
    conclusion = "received EVENT traffic through registerAllEventListener";
  } else if (state.callbackMessagesReceived > 0) {
    conclusion = "received CALLBACK traffic but no EVENT traffic";
  } else if (state.streamConnected === 0) {
    conclusion = "stream did not connect";
  }

  logLine("info", "final conclusion", {
    channel: channel.channel,
    name: channel.name,
    clientId: mask(channel.clientId),
    robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
    eventCallbacksReceived: state.eventCallbacksReceived,
    callbackMessagesReceived: state.callbackMessagesReceived,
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
    keepAlive: args.sdkKeepAlive,
    debug: args.sdkDebug,
  });

  logLine("info", "starting event stream verify", {
    channel: channel.channel,
    name: channel.name,
    clientId: mask(channel.clientId),
    robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
    workspace: channel.workspace || "",
    durationSec: args.durationSec,
    summaryEverySec: args.summaryEverySec,
    topicMode: "EVENT registerAllEventListener + CALLBACK diagnostic listeners",
    readinessHint: "This script is diagnostic only; it does not track SYSTEM REGISTERED and should not be used as backend verification readiness.",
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
    socket.on("close", (code, reason) => {
      state.streamDisconnected += 1;
      if (!shuttingDown) {
        state.reconnectSignals += 1;
      }
      state.lastDisconnectReason = typeof reason === "string" ? reason : String(reason || "");
      logLine("warn", "socket close", {
        channel: channel.channel,
        code,
        reason: state.lastDisconnectReason || "",
      });
    });
    socket.on("error", (err) => {
      state.socketError += 1;
      logLine("warn", "socket error", {
        channel: channel.channel,
        error: String(err),
      });
    });
  };

  client.registerAllEventListener((message) => {
    state.eventCallbacksReceived += 1;
    state.eventAcked += 1;
    state.lastEventAt = Date.now();
    state.lastEventTopic = message?.headers?.topic || message?.headers?.eventType || "(unknown)";
    state.lastMessageId = message?.headers?.messageId || "";

    logLine("info", "event received", {
      channel: channel.channel,
      name: channel.name,
      clientId: mask(channel.clientId),
      robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
      topic: state.lastEventTopic,
      messageId: state.lastMessageId ? mask(state.lastMessageId) : null,
      headerKeys: safeKeys(message?.headers),
      payloadKeys: (() => {
        try {
          const payload = JSON.parse(message?.data || "{}");
          return safeKeys(payload);
        } catch {
          return [];
        }
      })(),
    });

    return { status: "ok" };
  });

  const registerCallbackDiagnostic = (topic) => {
    client.registerCallbackListener(topic, async (message) => {
      state.callbackMessagesReceived += 1;
      state.lastEventAt = Date.now();
      state.lastCallbackTopic = message?.headers?.topic || topic;
      if (message?.headers?.messageId) {
        state.lastMessageId = String(message.headers.messageId);
      }

      logLine("info", "callback diagnostic received", {
        channel: channel.channel,
        name: channel.name,
        clientId: mask(channel.clientId),
        robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
        topic: state.lastCallbackTopic,
        messageId: state.lastMessageId ? mask(state.lastMessageId) : null,
        headerKeys: safeKeys(message?.headers),
      });

      const streamMessageId = message?.headers?.messageId ? String(message.headers.messageId) : "";
      if (!streamMessageId) {
        state.callbackAckFailed += 1;
        return;
      }
      try {
        client.socketCallBackResponse(streamMessageId, { success: true });
        state.callbackAcked += 1;
      } catch (err) {
        state.callbackAckFailed += 1;
        logLine("warn", "callback ack failed", {
          channel: channel.channel,
          topic,
          messageId: mask(streamMessageId),
          error: String(err),
        });
      }
    });
  };

  registerCallbackDiagnostic(TOPIC_ROBOT);
  registerCallbackDiagnostic(TOPIC_CARD);

  const socketBindTimer = setInterval(bindSocketEvents, 1000);
  const summaryTimer = setInterval(() => printSummary(state, channel, client), args.summaryEverySec * 1000);

  let ended = false;
  const shutdown = async (reason) => {
    if (ended) {
      return;
    }
    ended = true;
    shuttingDown = true;
    clearInterval(socketBindTimer);
    clearInterval(summaryTimer);
    try {
      client.disconnect();
    } catch (err) {
      logLine("warn", "disconnect failed", {
        channel: channel.channel,
        error: String(err),
      });
    }
    printSummary(state, channel, client);
    printFinalConclusion(state, channel, client);
    logLine("info", "shutdown", {
      channel: channel.channel,
      reason,
    });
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
      name: channel.name,
      clientId: mask(channel.clientId),
      robotCode: channel.robotCode ? mask(channel.robotCode) : "(missing)",
      subscriptions: ["EVENT:*", `CALLBACK:${TOPIC_ROBOT}`, `CALLBACK:${TOPIC_CARD}`],
    });
  } catch (err) {
    logLine("error", "stream connect failed", {
      channel: channel.channel,
      name: channel.name,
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
