#!/usr/bin/env node

import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DEFAULT_PYTHON = "/home/linziyao/.openclaw/scrapling-venv/bin/python";
const PYTHON = process.env.SCRAPLING_PYTHON_BIN || (existsSync(DEFAULT_PYTHON) ? DEFAULT_PYTHON : "python3");
const PY_ADAPTER = process.env.SCRAPLING_PY_ADAPTER || join(__dirname, "scrapling-adapter.py");

export function runScraplingAdapter(input = {}, runtime = {}) {
  const timeoutMs = Math.max(1000, Number(input.timeoutMs || 15000));
  const request = {
    url: input.url || "https://example.com/",
    operation: input.operation || "fetch",
    timeoutMs,
    requestId: input.requestId || null,
  };

  return new Promise((resolve) => {
    const startedAt = Date.now();
    const pythonBin = runtime.pythonBin || PYTHON;
    const adapterPath = runtime.adapterPath || PY_ADAPTER;
    if (!existsSync(adapterPath)) {
      resolve(failure(request, startedAt, "SCRAPLING_ADAPTER_MISSING", adapterPath));
      return;
    }

    const child = execFile(
      pythonBin,
      [adapterPath],
      {
        timeout: timeoutMs + 3000,
        maxBuffer: 5 * 1024 * 1024,
        env: { ...process.env, PYTHONUNBUFFERED: "1" },
      },
      (error, stdout, stderr) => {
        if (error) {
          resolve(failure(request, startedAt, error.killed ? "SCRAPLING_TIMEOUT" : "SCRAPLING_PROCESS_FAILED", error.message, stderr));
          return;
        }
        try {
          const parsed = JSON.parse(stdout.trim());
          resolve({ ...parsed, stderrPresent: Boolean(stderr.trim()) });
        } catch (parseError) {
          resolve(failure(request, startedAt, "SCRAPLING_STDOUT_NON_JSON", parseError.message, stderr));
        }
      },
    );
    child.stdin?.write(JSON.stringify(request));
    child.stdin?.end();
  });
}

function failure(request, startedAt, errorCode, message, stderr = "") {
  return {
    provider: "scrapling",
    operation: request.operation,
    success: false,
    statusCode: null,
    finalUrl: null,
    content: "",
    contentLength: 0,
    title: null,
    latencyMs: Date.now() - startedAt,
    errorCode,
    errorMessage: String(message || "").slice(0, 500),
    stderrPresent: Boolean(String(stderr || "").trim()),
  };
}

async function main() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  const input = raw ? JSON.parse(raw) : {};
  const result = await runScraplingAdapter(input);
  process.stdout.write(JSON.stringify(result));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error) => {
    process.stdout.write(JSON.stringify(failure({ operation: "health" }, Date.now(), "SCRAPLING_ADAPTER_FATAL", error.message)));
    process.exitCode = 1;
  });
}
