# DingTalk Account Allowlist Supervisor Fix Report

## Scope

This is a minimal supervisor-behavior fix for DingTalk account allowlisting.

It does not modify:

- DingTalk app credentials
- DingTalk robot code
- model selection

The active model remains `openai-codex/gpt-5.4`.

## Problem

The earlier allowlist implementation skipped non-allowlist accounts inside `startAccount()`, but the outer OpenClaw channel supervisor still treated that as a normal channel exit:

- `channel exited without an error`
- `auto-restart attempt ...`

That meant skipped accounts still entered the start/restart lifecycle, which defeats the purpose of staged single-account verification.

## Root Cause

Skipping inside `gateway.startAccount` is too late for supervisor semantics.

The supervisor logic decides restart behavior around resolved account metadata:

- `listAccountIds`
- `resolveAccount`
- `enabled`
- `disabledReason`

If an account is still considered enabled, the supervisor creates a tracked task and later treats a normal return as an exited channel.

## Fix

### Plugin runtime bundle

Patched:

- `/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js`

Changes:

1. Added allowlist helpers:
   - `parseDingTalkAccountAllowlistEnv()`
   - `isDingTalkAccountAllowedByEnv(accountId)`
   - `getDingTalkAccountAllowlistDisabledReason(accountId)`
2. In `resolveAccount()`:
   - non-allowlist accounts now resolve with `enabled: false`
3. Added `config.disabledReason`
   - returns:
     - `[dingtalk] account skipped by OPENCLAW_DINGTALK_ACCOUNTS: <name>`
4. Removed the old late skip from `gateway.startAccount`
   - non-allowlist accounts should now be blocked before task startup

### OpenClaw supervisor runtime

Patched:

- `/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/server-channels-BmRP5q1u.js`

Changes:

- when an account is disabled before startup, the supervisor now logs the resolved disabled reason once and returns before tracked-task startup

This prevents skipped accounts from reaching:

- `channel exited without an error`
- `auto-restart attempt`

## Expected Behavior

When:

```bash
OPENCLAW_DINGTALK_ACCOUNTS=studio
```

Then:

- `studio` starts normally
- `default`, `radar`, `archer`, `compass`, `signal`, `life` do not start
- they do not connect
- they do not call getEndpoint
- they do not emit channel-exited logs
- they do not emit auto-restart logs
- they only emit one clear skip reason:

```text
[dingtalk] account skipped by OPENCLAW_DINGTALK_ACCOUNTS: <name>
```

## Verification Script

Updated:

- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/verify-dingtalk-account-allowlist.mjs`

Capabilities:

- supports `--allowlist studio`
- also works from `OPENCLAW_DINGTALK_ACCOUNTS` env if `--allowlist` is omitted
- checks:
  - allowlist account has start/connect evidence
  - non-allowlist accounts do not have:
    - start/connect
    - getEndpoint/connect lifecycle evidence
    - `channel exited without an error`
    - `auto-restart attempt`
  - non-allowlist accounts do have skip logs
  - no:
    - `rawError=fetch failed`
    - `rawErrorPreview=fetch failed`
    - `LLM request failed: network connection error`
    - `Send message failed`
    - `Reply failed`
    - `timeout of 10000ms exceeded`

## Files Changed

- `/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js`
- `/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/server-channels-BmRP5q1u.js`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/verify-dingtalk-account-allowlist.mjs`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/DINGTALK_ACCOUNT_ALLOWLIST_SUPERVISOR_FIX_REPORT.md`

## Local Validation Performed

Executed:

```bash
node --check dist/index.js
node --check scripts/verify-dingtalk-account-allowlist.mjs
```

Both passed.

Live validation still requires a real gateway run such as:

```bash
OPENCLAW_DINGTALK_ACCOUNTS=studio openclaw gateway 2>&1 | tee /tmp/openclaw-gateway-studio.log
node scripts/verify-dingtalk-account-allowlist.mjs --log-file /tmp/openclaw-gateway-studio.log --allowlist studio
```
