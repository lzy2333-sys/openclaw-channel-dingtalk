#!/usr/bin/env node

/**
 * DingTalk Stream Event Subscription Verification Script
 *
 * Purpose: Verify DingTalk Stream channel connectivity for the
 * "已完成接入，验证连接通道" flow in the DingTalk developer console.
 *
 * Unlike dingtalk-stream-monitor.mjs (which only counts callbacks),
 * this script registers BOTH:
 *   - registerAllEventListener  → handles EVENT-type messages (verification events)
 *   - registerCallbackListener  → handles CALLBACK-type messages (robot msgs, cards)
 *
 * Duration: 300s (5 min) by default. Pass --duration <seconds> to override.
 * Credentials: from env DINGTALK_CLIENT_ID / DINGTALK_CLIENT_SECRET, or
 *              --client-id / --client-secret args.
 */

import { DWClient, TOPIC_ROBOT, TOPIC_CARD } from "dingtalk-stream";
import { getCliValue, loadEnvFile, parseArgs } from "./monitor-env.mjs";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// ---- helpers ----

function mask(value) {
  if (!value || value.length <= 8) return "***";
  return value.slice(0, 4) + "..." + value.slice(-4);
}

function nowIso() {
  return new Date().toISOString();
}

function safeKeys(obj) {
  if (!obj || typeof obj !== "object") return "(not an object)";
  return Object.keys(obj).join(", ");
}

function safeTopic(res) {
  try {
    const headers = res?.headers;
    if (headers && typeof headers === "object") {
      return headers.topic || headers.type || "(no topic in headers)";
    }
    return "(no headers)";
  } catch {
    return "(parse error)";
  }
}

function summarizePayload(dataStr) {
  if (!dataStr) return "(empty)";
  try {
    const obj = JSON.parse(dataStr);
    return "keys: " + safeKeys(obj) + " | type=" + (obj.type || "?");
  } catch {
    return "raw(" + dataStr.length + " chars): " + dataStr.slice(0, 80);
  }
}

// ---- state ----

const startMs = Date.now();
let callbackCount = 0;
let eventCount = 0;
let ackOk = 0;
let ackFail = 0;

function logLine(level, message, extra) {
  const payload = extra ? " " + JSON.stringify(extra) : "";
  console.log(nowIso() + " " + level + " " + message + payload);
}

// ---- main ----

async function main() {
  const envFile = getCliValue(process.argv.slice(2), "--env-file") || ".env.dingtalk-monitor.local";
  const envLoadResult = loadEnvFile(envFile);
  const args = parseArgs(process.argv.slice(2));
  const clientId = args.clientId;
  const clientSecret = args.clientSecret;
  const durationSec = args.durationSec > 0 ? args.durationSec : 300;

  if (!clientId || !clientSecret) {
    console.error(
      "Missing required credentials. Provide via env (`DINGTALK_CLIENT_ID`, `DINGTALK_CLIENT_SECRET`) or args (`--client-id`, `--client-secret`).",
    );
    process.exit(1);
  }

  logLine("info", "dingtalk-stream-event-verify starting", {
    clientId: mask(clientId),
    durationSec,
    description: "EVENT + CALLBACK listener for platform verification",
  });

  const client = new DWClient({
    clientId,
    clientSecret,
    keepAlive: true,
  });

  // ---- register ALL event listener (for EVENT-type verification) ----
  client.registerAllEventListener((message) => {
    eventCount += 1;
    const headers = message?.headers || {};
    const msgId = headers.messageId || headers.MessageId || "?";
    const topic = headers.topic || "?";

    logLine("info", "EVENT received", {
      count: eventCount,
      topic,
      messageId: mask(String(msgId)),
      headerKeys: safeKeys(headers),
      payloadSummary: summarizePayload(message?.data),
    });

    // Return data to be sent in the ACK response (SDK sends code=200 automatically)
    return JSON.stringify({ status: "ok" });
  });

  // ---- register CALLBACK listeners ----
  function handleCallback(topicName) {
    return async (res) => {
      callbackCount += 1;
      const streamMessageId = res?.headers?.messageId;
      const topic = res?.headers?.topic || topicName;
      const msgId = (() => {
        try { return JSON.parse(res.data)?.msgId; } catch { return "?"; }
      })();

      logLine("info", "CALLBACK received", {
        count: callbackCount,
        topic,
        streamMessageId: streamMessageId ? mask(streamMessageId) : "(none)",
        msgId: mask(String(msgId)),
        headerKeys: safeKeys(res?.headers),
        payloadSummary: summarizePayload(res?.data),
      });

      if (streamMessageId) {
        try {
          client.socketCallBackResponse(streamMessageId, { success: true });
          ackOk += 1;
          logLine("info", "CALLBACK ack OK", { ackOk, callbackCount });
        } catch (err) {
          ackFail += 1;
          logLine("warn", "CALLBACK ack FAILED", {
            error: String(err),
            streamMessageId: mask(streamMessageId),
          });
        }
      } else {
        logLine("warn", "CALLBACK missing streamMessageId, cannot ack", {
          headerKeys: safeKeys(res?.headers),
        });
      }
    };
  }

  client.registerCallbackListener(TOPIC_ROBOT, handleCallback("TOPIC_ROBOT"));
  client.registerCallbackListener(TOPIC_CARD, handleCallback("TOPIC_CARD"));

  // ---- connect ----
  try {
    await client.connect();
    logLine("info", "stream connected — listening for verification events", {
      totalListeners: "2 CALLBACK topics + 1 EVENT listener",
    });
  } catch (err) {
    logLine("error", "stream connect failed", { error: String(err) });
    process.exit(1);
  }

  // ---- periodic status ----
  const statusTimer = setInterval(() => {
    const uptime = Math.floor((Date.now() - startMs) / 1000);
    logLine("info", "status", {
      uptimeSec: uptime,
      eventsReceived: eventCount,
      callbacksReceived: callbackCount,
      acksOk: ackOk,
      acksFail: ackFail,
    });
  }, 30000);

  // ---- shutdown ----
  let ended = false;
  const shutdown = async (reason) => {
    if (ended) return;
    ended = true;
    clearInterval(statusTimer);
    logLine("info", "shutting down", {
      reason,
      totalEvents: eventCount,
      totalCallbacks: callbackCount,
      totalAcksOk: ackOk,
      totalAcksFail: ackFail,
    });
    try {
      client.disconnect();
    } catch (err) {
      logLine("warn", "disconnect error", { error: String(err) });
    }
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));

  setTimeout(() => shutdown("duration-reached"), durationSec * 1000);

  logLine("info", "ready for verification", {
    hint: "Go to DingTalk console → Event Subscriptions → click '已完成接入，验证连接通道'",
    listeningFor: durationSec + " seconds",
  });
}

void main();
