import { beforeEach, describe, expect, it, vi } from "vitest";

const { execFileMock } = vi.hoisted(() => ({
  execFileMock: vi.fn(),
}));

vi.mock("node:child_process", () => ({
  execFile: execFileMock,
}));

import { handleLeadCommandDispatch, parseLeadCommand } from "../../src/command/lead-command-service";

describe("lead-command-service", () => {
  beforeEach(() => {
    execFileMock.mockReset();
  });

  it("parses dry-run command with provider and limit", () => {
    expect(
      parseLeadCommand("/lead dry-run --provider brightdata --limit 10 mining conveyor belt distributors in South Africa")
    ).toEqual({
      kind: "dry-run",
      provider: "brightdata",
      limit: 10,
      maxPages: 3,
      timeoutMs: 8000,
      maxBytes: 500000,
      saveReviewQueue: false,
      allowPublicWebReadonly: false,
      realSearchSmoke: false,
      query: "mining conveyor belt distributors in South Africa",
    });
  });

  it("routes crm-preview dry-run command with review queue flag", () => {
    expect(
      parseLeadCommand("/lead dry-run --provider crm-preview --limit 10 --save-review-queue mining conveyor belt distributors in South Africa")
    ).toEqual({
      kind: "dry-run",
      provider: "crm-preview",
      limit: 10,
      maxPages: 3,
      timeoutMs: 8000,
      maxBytes: 500000,
      saveReviewQueue: true,
      allowPublicWebReadonly: false,
      realSearchSmoke: false,
      query: "mining conveyor belt distributors in South Africa",
    });
  });

  it("routes public-web-preview dry-run command with readonly flag", () => {
    expect(
      parseLeadCommand("/lead dry-run --provider public-web-preview --limit 10 --allow-public-web-readonly mining conveyor belt distributors in South Africa")
    ).toEqual({
      kind: "dry-run",
      provider: "public-web-preview",
      limit: 10,
      maxPages: 3,
      timeoutMs: 8000,
      maxBytes: 500000,
      saveReviewQueue: false,
      allowPublicWebReadonly: true,
      realSearchSmoke: false,
      query: "mining conveyor belt distributors in South Africa",
    });
  });

  it("routes public-web-preview real-search-smoke command", () => {
    expect(
      parseLeadCommand("/lead dry-run --provider public-web-preview --limit 3 --max-pages 1 --allow-public-web-readonly --real-search-smoke mining conveyor belt distributors in South Africa")
    ).toEqual({
      kind: "dry-run",
      provider: "public-web-preview",
      limit: 3,
      maxPages: 1,
      timeoutMs: 8000,
      maxBytes: 500000,
      saveReviewQueue: false,
      allowPublicWebReadonly: true,
      realSearchSmoke: true,
      query: "mining conveyor belt distributors in South Africa",
    });
  });

  it("blocks unsafe verbs", async () => {
    const sendReply = vi.fn().mockResolvedValue(undefined);

    await expect(handleLeadCommandDispatch({
      extractedText: "/lead run --provider brightdata test",
      sendReply,
    })).resolves.toBe(true);

    expect(sendReply).toHaveBeenCalledTimes(1);
    expect(sendReply.mock.calls[0]?.[0]).toContain("Only /lead dry-run is allowed");
    expect(execFileMock).not.toHaveBeenCalled();
  });

  it("blocks /lead apply", async () => {
    const sendReply = vi.fn().mockResolvedValue(undefined);

    await expect(handleLeadCommandDispatch({
      extractedText: "/lead apply mining conveyor distributors",
      sendReply,
    })).resolves.toBe(true);

    expect(sendReply).toHaveBeenCalledTimes(1);
    expect(sendReply.mock.calls[0]?.[0]).toContain("Only /lead dry-run is allowed");
    expect(execFileMock).not.toHaveBeenCalled();
  });

  it("blocks /lead send", async () => {
    const sendReply = vi.fn().mockResolvedValue(undefined);

    await expect(handleLeadCommandDispatch({
      extractedText: "/lead send mining conveyor distributors",
      sendReply,
    })).resolves.toBe(true);

    expect(sendReply).toHaveBeenCalledTimes(1);
    expect(sendReply.mock.calls[0]?.[0]).toContain("Only /lead dry-run is allowed");
    expect(execFileMock).not.toHaveBeenCalled();
  });

  it("executes the dry-run CLI for safe commands", async () => {
    execFileMock.mockImplementation((_file, _args, _options, callback) => {
      callback(null, "# Lead Discovery Dry-run Report\n\n## Execution Mode\ndry-run only\n", "");
    });
    const sendReply = vi.fn().mockResolvedValue(undefined);

    await expect(handleLeadCommandDispatch({
      extractedText: "/lead dry-run --provider brightdata --limit 8 mining conveyor distributors",
      sendReply,
    })).resolves.toBe(true);

    expect(execFileMock).toHaveBeenCalledTimes(1);
    expect(sendReply).toHaveBeenCalledTimes(1);
    expect(sendReply.mock.calls[0]?.[0]).toContain("Lead Discovery Dry-run Report");
  });

  it("passes --save-review-queue through to the CLI", async () => {
    execFileMock.mockImplementation((_file, _args, _options, callback) => {
      callback(null, "# Lead Discovery Dry-run Report\n\n## Review Queue\n- saved: true\n", "");
    });
    const sendReply = vi.fn().mockResolvedValue(undefined);

    await expect(handleLeadCommandDispatch({
      extractedText: "/lead dry-run --provider crm-preview --limit 10 --save-review-queue mining conveyor distributors",
      sendReply,
    })).resolves.toBe(true);

    expect(execFileMock).toHaveBeenCalledTimes(1);
    expect(execFileMock.mock.calls[0]?.[1]).toContain("--save-review-queue");
    expect(sendReply.mock.calls[0]?.[0]).toContain("saved: true");
  });

  it("passes --allow-public-web-readonly through to the CLI", async () => {
    execFileMock.mockImplementation((_file, _args, _options, callback) => {
      callback(null, "# Lead Discovery Dry-run Report\n\n## Compliance Notes\n- realHttpCalled=true because public web read-only discovery was explicitly enabled.\n", "");
    });
    const sendReply = vi.fn().mockResolvedValue(undefined);

    await expect(handleLeadCommandDispatch({
      extractedText: "/lead dry-run --provider public-web-preview --limit 10 --allow-public-web-readonly mining conveyor distributors",
      sendReply,
    })).resolves.toBe(true);

    expect(execFileMock).toHaveBeenCalledTimes(1);
    expect(execFileMock.mock.calls[0]?.[1]).toContain("--allow-public-web-readonly");
    expect(sendReply.mock.calls[0]?.[0]).toContain("realHttpCalled=true because public web read-only discovery was explicitly enabled.");
  });

  it("passes --real-search-smoke through to the CLI", async () => {
    execFileMock.mockImplementation((_file, _args, _options, callback) => {
      callback(null, "# Lead Discovery Dry-run Report\n\n## Real Search Smoke\n- enabled: true\n", "");
    });
    const sendReply = vi.fn().mockResolvedValue(undefined);

    await expect(handleLeadCommandDispatch({
      extractedText: "/lead dry-run --provider public-web-preview --limit 3 --max-pages 1 --allow-public-web-readonly --real-search-smoke mining conveyor distributors",
      sendReply,
    })).resolves.toBe(true);

    expect(execFileMock).toHaveBeenCalledTimes(1);
    expect(execFileMock.mock.calls[0]?.[1]).toContain("--real-search-smoke");
    expect(sendReply.mock.calls[0]?.[0]).toContain("Real Search Smoke");
  });
});
