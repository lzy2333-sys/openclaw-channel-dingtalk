# DingTalk Proxy Env Restore Runtime Fix Report

## Scope

This change is a minimal runtime fix for the real OpenClaw gateway entry path:

- `/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/index.js gateway`
- DingTalk plugin runtime bundle:
  - `/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js`

No DingTalk credentials were changed. No model selection was changed. The gateway remains on `openai-codex/gpt-5.4`.

## Root Cause

The real running DingTalk plugin bundle still contained startup-time global proxy env deletion logic:

- `delete process.env.HTTP_PROXY`
- `delete process.env.HTTPS_PROXY`
- `delete process.env.ALL_PROXY`
- lowercase variants as well

It also emitted:

- `[DingTalk] Cleared stream proxy env keys: ...`

That logic ran during gateway startup, not only during DingTalk Stream connect/getEndpoint. As a result, later `openai-codex` provider requests could no longer read proxy env from `process.env`, leading to:

- `LLM request failed: network connection error`
- `rawError=fetch failed`

## Fix

Patched `/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js`:

1. Removed startup-time global proxy env clearing.
2. Added scoped proxy env isolation with snapshot + restore.
3. Applied the isolation only around DingTalk Stream `connect()` execution.
4. Added `finally` restoration.
5. Added depth/ref-count protection for concurrent account connects.

Runtime behavior is now:

- Before DingTalk Stream connect:
  - snapshot current proxy env
  - temporarily clear only for the connect scope
- After connect completes or throws:
  - restore original proxy env in `finally`
- If multiple accounts connect concurrently:
  - restoration waits until the last in-flight scoped connect finishes

## Provider Path Confirmation

`openai-codex/gpt-5.4` is not using a `child_process` Codex CLI path here.

The active request path is OpenClaw's built-in `openai-codex` provider stack using OpenAI/Codex runtime code and undici/fetch-based transport. That provider must be able to see `HTTP_PROXY` / `HTTPS_PROXY` / `ALL_PROXY` at model-call time.

## Files Changed

- `/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/verify-openai-codex-provider-proxy.mjs`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/DINGTALK_PROXY_ENV_RESTORE_RUNTIME_FIX_REPORT.md`

## Verification Updates

Updated `scripts/verify-openai-codex-provider-proxy.mjs` to verify:

- current Node process can see proxy env
- undici dispatcher normalization still works
- live fetch no longer fails at transport layer
- inbound log matching is case-insensitive and accepts `[dingtalk] Inbound: from=`
- logs do not contain:
  - `LLM request failed: network connection error`
  - `rawError=fetch failed`
  - `rawErrorPreview=fetch failed`
- logs do not contain the legacy global clear marker:
  - `[DingTalk] Cleared stream proxy env keys:`
- logs must contain restore evidence, such as:
  - `[DingTalk] Restored proxy env keys after stream connect(): ...`

## Local Validation Performed

Executed:

```bash
node scripts/verify-openai-codex-provider-proxy.mjs
```

Observed:

- proxy env visible to current Node process
- dispatcher normalized from `ProxyAgent` to `EnvHttpProxyAgent`
- live fetch completed without transport-level `fetch failed`

## Expected Runtime Log Outcome

After restarting the real gateway, the log should no longer show a startup-only permanent clear like:

```text
[DingTalk] Cleared stream proxy env keys: ...
```

Instead, if stream proxy bypass is needed, logs should show scoped clear and restore:

```text
[DingTalk] Temporarily cleared stream proxy env keys for connect(): ...
[DingTalk] Restored proxy env keys after stream connect(): ...
```

And after DingTalk callback / inbound handling, the `openai-codex` model call should no longer fail with transport-level:

```text
rawError=fetch failed
```

## Remaining Validation Needed

One live end-to-end gateway restart plus a real DingTalk message is still needed to confirm:

- callback received
- inbound handled
- proxy env restored after stream connect
- `openai-codex` model call succeeds
- reply/send stage is reached
