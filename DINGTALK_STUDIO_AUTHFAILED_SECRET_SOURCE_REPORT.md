# DingTalk Studio AuthFailed Secret Source Report

## 1. 结论

`studio` 的 `clientId/clientSecret` 实际读取来源是：

- `/home/linziyao/.openclaw/openclaw.json:channels.dingtalk.accounts.studio`

它会覆盖顶层默认：

- `/home/linziyao/.openclaw/openclaw.json:channels.dingtalk`

当前没有发现环境变量或 `.env` 文件中的 DingTalk 凭据覆盖。

## 2. 只读检查范围

已检查：

- `/home/linziyao/.openclaw/openclaw.json`
- `/home/linziyao/.openclaw/.env`
- `/home/linziyao/.openclaw/workspace/.env`
- 当前进程环境变量
- `src/config.ts`
- `scripts/dingtalk-event-stream-official-smoke.mjs`
- `scripts/dingtalk-event-stream-verify.mjs`
- `scripts/dingtalk-robot-callback-smoke.mjs`

## 3. 配置优先级

本地代码 `src/config.ts` 的优先级是：

1. `channels.dingtalk.accounts.<accountId>` 的字段
2. `channels.dingtalk` 顶层默认字段

对应逻辑：

- `getConfig(cfg, "studio")`
- 命中 `dingtalk.accounts.studio`
- 调用 `mergeAccountWithDefaults()`
- account 级字段优先于 top-level

## 4. studio 相关来源检查结果

### 4.1 顶层 fallback 来源

来源文件：

- `/home/linziyao/.openclaw/openclaw.json:channels.dingtalk`

结果：

- `clientId` 是否等于 `dinghr9fzpgzlzteyju1`：否
- `clientSecret` 是否存在：是
- `clientSecret` 长度：64

### 4.2 studio account override 来源

来源文件：

- `/home/linziyao/.openclaw/openclaw.json:channels.dingtalk.accounts.studio`

结果：

- `clientId` 是否等于 `dinghr9fzpgzlzteyju1`：是
- `clientSecret` 是否存在：是
- `clientSecret` 长度：64

### 4.3 最终实际读取来源

最终生效来源：

- `/home/linziyao/.openclaw/openclaw.json:channels.dingtalk.accounts.studio (merged over top-level)`

最终结果：

- `clientId` 是否等于 `dinghr9fzpgzlzteyju1`：是
- `clientSecret` 是否存在：是
- `clientSecret` 长度：64

## 5. 是否存在多个 studio secret 来源

存在多个“候选” secret 来源，但只有一个最终生效来源。

候选来源有两个：

1. `/home/linziyao/.openclaw/openclaw.json:channels.dingtalk`
2. `/home/linziyao/.openclaw/openclaw.json:channels.dingtalk.accounts.studio`

是否冲突：

- 是，存在双来源
- 但优先级明确
- 最终生效的是 `accounts.studio.clientSecret`

## 6. 环境变量检查结果

已检查以下环境变量是否存在：

- `DINGTALK_CLIENT_ID`
- `DINGTALK_CLIENT_SECRET`
- `OPENCLAW_DINGTALK_CLIENT_ID`
- `OPENCLAW_DINGTALK_CLIENT_SECRET`
- `STUDIO_CLIENT_ID`
- `STUDIO_CLIENT_SECRET`

结果：

- 都不存在

因此当前脚本没有从这些环境变量读取 `studio` 凭据。

## 7. .env 文件检查结果

已检查：

- `/home/linziyao/.openclaw/.env`
- `/home/linziyao/.openclaw/workspace/.env`

结果：

- 未发现与 DingTalk Studio 凭据相关的环境变量项

## 8. 脚本实际读取方式

`scripts/dingtalk-event-stream-official-smoke.mjs` 的读取逻辑是：

1. 读取 `/home/linziyao/.openclaw/openclaw.json`
2. 取 `channels.dingtalk`
3. 若指定 `--channel studio`
4. 用 `channels.dingtalk.accounts.studio` 覆盖顶层默认字段
5. 最终把合并后的 `clientId/clientSecret` 传给 SDK `DWClient`

没有读取：

- `.env`
- `.env.local`
- `.env.*`
- `DINGTALK_CLIENT_SECRET`

## 9. 对 401 authFailed 的含义

当前 `studio` 的 `clientId` 是正确命中的。

因此如果 `getEndpoint` 仍返回：

- `401`
- `authFailed`

在“已绕过代理”的前提下，最优先怀疑的是：

- `/home/linziyao/.openclaw/openclaw.json` 中 `channels.dingtalk.accounts.studio.clientSecret` 已失效、复制错误、不是当前 `dinghr9fzpgzlzteyju1` 对应的 AppSecret

而不是：

- 读到了环境变量
- 读到了 `.env`
- 读错了 channel

## 10. 下一步建议

下一步应修改的目标是：

- `/home/linziyao/.openclaw/openclaw.json`

更具体地说：

- `channels.dingtalk.accounts.studio.clientSecret`

不建议改：

- 顶层 `channels.dingtalk.clientSecret`

因为 `studio` 账号当前明确有自己的 account-level override，并且它才是最终生效来源。

