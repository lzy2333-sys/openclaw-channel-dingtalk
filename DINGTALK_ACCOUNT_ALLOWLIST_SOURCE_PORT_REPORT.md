# DingTalk Account Allowlist Source Port Report

## Goal

Port the `OPENCLAW_DINGTALK_ACCOUNTS` allowlist behavior from runtime-only `dist` edits into repository source code, while preserving the existing behavior:

- no schema changes
- no credential changes
- no model changes
- non-allowlist accounts must not enter channel start/restart lifecycle

## Source Files Updated

- `/home/linziyao/.openclaw/extensions/dingtalk-src/src/channel.ts`

Changes made in source:

1. Added allowlist env parsing:
   - `parseDingTalkAccountAllowlistEnv()`
   - `isDingTalkAccountAllowedByEnv(accountId)`
   - `getDingTalkAccountAllowlistDisabledReason(accountId)`
2. Updated `resolveAccount()`:
   - non-allowlist accounts now resolve with `enabled: false`
3. Added `disabledReason` on the channel config:
   - returns:
     - `[dingtalk] account skipped by OPENCLAW_DINGTALK_ACCOUNTS: <name>`

This is the source-level equivalent of the logic already present in the current `dist/index.js`.

## Dist And Runtime State

The current workspace still contains matching runtime behavior in:

- `/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js`

That is expected and currently necessary because the real runtime consumes `dist/index.js`.

## Remaining Dist-Only Implementation

Yes. One important piece still exists only outside this repo source tree:

- `/home/linziyao/.nvm/versions/node/v22.22.2/lib/node_modules/openclaw/dist/server-channels-BmRP5q1u.js`

That global OpenClaw runtime patch is what logs the disabled reason once at supervisor level and avoids the old misleading restart lifecycle behavior in the observed runtime.

So the allowlist feature is now represented in repo source, but the current local host's supervisor logging behavior still depends on the installed OpenClaw runtime patch.

## Verification Script

Retained and used:

- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/verify-dingtalk-account-allowlist.mjs`

It now supports:

- `--allowlist studio`
- env fallback from `OPENCLAW_DINGTALK_ACCOUNTS`
- ANSI stripping
- loose skip-log matching
- negative checks for:
  - `getEndpoint`
  - `connect`
  - `client connected successfully`
  - `channel exited`
  - `auto-restart`
  - `rawError=fetch failed`
  - `LLM request failed`
  - `Send message failed`
  - `Reply failed`
  - `timeout`

## Commands Run

### Grep

Executed:

```bash
grep -R "OPENCLAW_DINGTALK_ACCOUNTS" -n . --exclude-dir=node_modules --exclude-dir=.git --exclude-dir=.next | head -n 100
```

Result:

- source now includes `src/channel.ts`
- verification script includes the env
- `dist/index.js` still includes the runtime copy
- reports include documentation references

### Script Syntax Check

Executed:

```bash
node --check scripts/verify-dingtalk-account-allowlist.mjs
```

Result:

- passed

### Project Build / Existing Build Command

This repository does not define `npm run build`.

The closest existing verification command is:

```bash
npm run type-check
```

Result:

- failed
- failure is due to missing `openclaw` peer module/type declarations in this environment
- this is a pre-existing environment issue, not specific to the allowlist changes

### Dist Syntax Check

Executed:

```bash
node --check dist/index.js
```

Result:

- passed

## Real Acceptance

Requested command:

```bash
OPENCLAW_DINGTALK_ACCOUNTS=studio openclaw-dingtalk-gateway 2>&1 | tee /tmp/openclaw-gateway-studio.log
node scripts/verify-dingtalk-account-allowlist.mjs --log-file /tmp/openclaw-gateway-studio.log --allowlist studio
```

Observed in this environment:

- `openclaw-dingtalk-gateway` command is not installed / not found
- therefore I could not execute the exact live acceptance command here

The shell result was:

```text
/bin/bash: line 1: openclaw-dingtalk-gateway: command not found
```

## Do You Need `git add -f dist`?

Yes, if you want to commit the current runnable bundle from this workspace.

Reason:

- `dist/` is ignored
- the real runtime currently consumes `dist/index.js`
- the repo now has the source implementation in `src/channel.ts`, but without a reproducible build command in this repo, committing only source will not update the ignored runtime bundle automatically

If you have an external packaging pipeline that reliably rebuilds `dist/index.js`, then `git add -f dist` is not strictly required. In the current local setup, it is the safer choice.

## Final Status

- source port completed in `src/channel.ts`
- runtime `dist/index.js` still contains the active implementation
- global OpenClaw supervisor patch still exists only in installed host `dist`
- script verification path is intact
- exact requested live acceptance command could not be run because the command is unavailable on this machine
