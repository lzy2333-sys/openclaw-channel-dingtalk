import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { runScraplingAdapter } from "../../scripts/scrapling-adapter.mjs";

describe("scrapling adapter", () => {
  let tempDir = "";

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "scrapling-adapter-"));
  });

  afterEach(async () => {
    if (tempDir) await fs.rm(tempDir, { recursive: true, force: true });
  });

  async function writePython(name: string, body: string) {
    const file = path.join(tempDir, name);
    await fs.writeFile(file, body, "utf8");
    return file;
  }

  it("fails when adapter command does not exist", async () => {
    const result = await runScraplingAdapter({ operation: "health" }, { adapterPath: path.join(tempDir, "missing.py") });
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("SCRAPLING_ADAPTER_MISSING");
  });

  it("fails when stdout is not JSON", async () => {
    const adapterPath = await writePython("non-json.py", "print('not json')\n");
    const result = await runScraplingAdapter({ operation: "health" }, { pythonBin: "python3", adapterPath });
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("SCRAPLING_STDOUT_NON_JSON");
  });

  it("terminates timed out process", async () => {
    const adapterPath = await writePython("sleep.py", "import time\ntime.sleep(5)\n");
    const result = await runScraplingAdapter({ operation: "health", timeoutMs: 1000 }, { pythonBin: "python3", adapterPath });
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("SCRAPLING_TIMEOUT");
  });

  it("reports missing module import failure through health output", async () => {
    const adapterPath = await writePython(
      "module-fail.py",
      "import json\nprint(json.dumps({'provider':'scrapling','operation':'health','success':False,'errorCode':'SCRAPLING_IMPORT_FAILED'}))\n",
    );
    const result = await runScraplingAdapter({ operation: "health" }, { pythonBin: "python3", adapterPath });
    expect(result.success).toBe(false);
    expect(result.errorCode).toBe("SCRAPLING_IMPORT_FAILED");
  });

  it("does not let node or firecrawl responses count as Scrapling success", async () => {
    const result = await runScraplingAdapter({ operation: "health" });
    expect(result.provider).toBe("scrapling");
    expect(result.success).toBe(true);
    expect(result.modulePath).toContain("scrapling");
  });
});
