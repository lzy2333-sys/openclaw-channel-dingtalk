# DingTalk Account Allowlist Fix Report

## Scope

This change adds a minimal runtime account allowlist for the real DingTalk plugin bundle without modifying OpenClaw config schema or account credentials.

Environment variable:

- `OPENCLAW_DINGTALK_ACCOUNTS=studio`
- `OPENCLAW_DINGTALK_ACCOUNTS=radar`
- `OPENCLAW_DINGTALK_ACCOUNTS=studio,radar`

## Problem

The current proxy-isolation design is safe for single-account verification, but there is still an operational risk when multiple DingTalk accounts run at the same time:

- one account can enter DingTalk reconnect
- reconnect temporarily clears proxy env keys for DingTalk direct network
- another account may start an `openai-codex` model call during that exact window
- that model call can then fail with `rawError=fetch failed`

Because of that, multi-bot full parallel acceptance should be staged account by account.

## Fix

Patched the real runtime bundle:

- `/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js`

Added:

- `parseDingTalkAccountAllowlistEnv()`
- `isDingTalkAccountAllowedByEnv(accountId)`

Behavior:

- if `OPENCLAW_DINGTALK_ACCOUNTS` is not set, all configured DingTalk accounts continue to start
- if it is set, only listed accounts start
- all other accounts are skipped at `gateway.startAccount`

Skip log:

```text
[dingtalk] account skipped by OPENCLAW_DINGTALK_ACCOUNTS: <name>
```

This avoids touching `~/.openclaw/openclaw.json` with unsupported `enabled/disabled` properties.

## Validation Script

Added:

- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/verify-dingtalk-account-allowlist.mjs`

It verifies:

- when `OPENCLAW_DINGTALK_ACCOUNTS=studio`, the log shows `studio` startup/connect evidence
- `signal` / `radar` / `default` do not show DingTalk Stream start/connect evidence
- optional skip logs are recognized
- the log does not contain:
  - `rawError=fetch failed`
  - `rawErrorPreview=fetch failed`
  - `LLM request failed: network connection error`
  - `Send message failed`
  - `Reply failed`
  - `timeout of 10000ms exceeded`

## Files Changed

- `/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/verify-dingtalk-account-allowlist.mjs`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/DINGTALK_ACCOUNT_ALLOWLIST_FIX_REPORT.md`

## Suggested Usage

Start a single account for staged acceptance:

```bash
OPENCLAW_DINGTALK_ACCOUNTS=studio openclaw gateway 2>&1 | tee /tmp/openclaw-gateway-studio.log
node scripts/verify-dingtalk-account-allowlist.mjs --log-file /tmp/openclaw-gateway-studio.log
```

Or explicitly:

```bash
OPENCLAW_DINGTALK_ACCOUNTS=studio node scripts/verify-dingtalk-account-allowlist.mjs --log-file /tmp/openclaw-gateway-studio.log --allowlist studio
```

## Local Validation Performed

Syntax validation was run for:

```bash
node --check dist/index.js
node --check scripts/verify-dingtalk-account-allowlist.mjs
```

The live allowlist log check still depends on a real gateway run with `OPENCLAW_DINGTALK_ACCOUNTS` set.
