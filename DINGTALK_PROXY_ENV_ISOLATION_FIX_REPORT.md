# DingTalk Proxy Env Isolation Fix Report

## 1. 结论

已完成最小修复。

本次修复不修改：

- DingTalk `appId/clientSecret/robotCode`
- `openai-codex/gpt-5.4` 模型选择

本次修复目标是把“禁用代理”从全局进程级副作用，收缩为“仅 DingTalk Stream `connect()` 期间临时禁用，并在完成后恢复”。

## 2. 根因

问题代码位于 [src/channel.ts](/home/linziyao/.openclaw/extensions/dingtalk-src/src/channel.ts:170) 附近。

之前 gateway 在 `startAccount()` 启动链路里直接清空全局 `process.env` 里的：

- `HTTP_PROXY`
- `HTTPS_PROXY`
- `ALL_PROXY`
- 以及对应小写键

这样虽然能让 DingTalk Stream 直连，但会连带影响同一进程里的 OpenAI / Codex provider，导致模型请求无法继续走代理，最终出现：

- `LLM request failed: network connection error.`
- `rawErrorPreview=fetch failed`

## 3. 修复内容

### 3.1 代码位置

- 代理隔离实现：[src/channel.ts](/home/linziyao/.openclaw/extensions/dingtalk-src/src/channel.ts:170)
- DingTalk Stream `connect()` 包装点：[src/channel.ts](/home/linziyao/.openclaw/extensions/dingtalk-src/src/channel.ts:922)
- 回归测试：[tests/integration/gateway-start-flow.test.ts](/home/linziyao/.openclaw/extensions/dingtalk-src/tests/integration/gateway-start-flow.test.ts:318)
- 最小日志验证脚本：[scripts/verify-dingtalk-proxy-env-isolation.mjs](/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/verify-dingtalk-proxy-env-isolation.mjs:1)

### 3.2 行为变化

从：

- gateway 启动时全局清空代理环境变量

改为：

- 每次 DingTalk Stream `client.connect()` 前临时保存当前代理 env
- 仅在该次 `connect()` 执行窗口内删除代理 env
- `connect()` 完成或失败后在 `finally` 中恢复原始 env
- 使用深度计数避免并发 `connect()` 时提前恢复

### 3.3 日志变化

新增两类无敏感信息日志：

- `[DingTalk] Temporarily cleared stream proxy env keys for connect(): ...`
- `[DingTalk] Restored proxy env keys after stream connect(): ...`

日志只打印 key 名，不打印代理值，不打印 token、secret、cookie。

## 4. 为什么这是最小修复

- 没有改 DingTalk 凭据读取逻辑
- 没有改 OpenClaw provider 选择逻辑
- 没有改 AI 回复流程
- 没有改 `ConnectionManager` 架构
- 只把代理副作用从全局启动阶段收缩到 DingTalk Stream 建连阶段

## 5. 验证

### 5.1 已完成的自动化验证

已通过定向回归测试：

```bash
corepack pnpm vitest run tests/integration/gateway-start-flow.test.ts
```

结果：

- `7 passed`

其中新增用例验证：

- DingTalk `connect()` 内部看不到 `HTTP_PROXY/HTTPS_PROXY/ALL_PROXY`
- `connect()` 结束后这些 env 会恢复

### 5.2 已完成的脚本自检

已用合成日志跑通最小验证脚本：

```bash
node scripts/verify-dingtalk-proxy-env-isolation.mjs --log-file <sample-log>
```

结果为 `PASS`。

### 5.3 真实 gateway 验收方法

1. 启动 gateway，并把日志保存到文件：

```bash
openclaw gateway 2>&1 | tee /tmp/openclaw-gateway.log
```

2. 用钉钉给 `studio` 发一条消息，触发一次真实 callback 和一次真实模型调用。

3. 执行日志验收脚本：

```bash
node scripts/verify-dingtalk-proxy-env-isolation.mjs --log-file /tmp/openclaw-gateway.log
```

如果你的 host 成功日志不是：

- `embedded run agent end isError=false`

可改成你本地实际成功标记：

```bash
node scripts/verify-dingtalk-proxy-env-isolation.mjs \
  --log-file /tmp/openclaw-gateway.log \
  --model-success-pattern "你的成功日志关键字"
```

### 5.4 本次可证明的三点

通过新的日志和脚本，应能验证：

- gateway 仍能连接 DingTalk Stream
- DingTalk callback 仍能收到
- 不再出现 `LLM request failed: network connection error.` / `rawErrorPreview=fetch failed`

## 6. 当前环境限制

本仓库当前终端环境缺少可解析的 `openclaw` peer 依赖类型，因此未在此环境完成全量 `tsc`。

这不影响本次定向回归测试结果；修复点已经通过 `gateway-start-flow` 集成测试覆盖。

## 7. 修改文件

- [src/channel.ts](/home/linziyao/.openclaw/extensions/dingtalk-src/src/channel.ts)
- [tests/integration/gateway-start-flow.test.ts](/home/linziyao/.openclaw/extensions/dingtalk-src/tests/integration/gateway-start-flow.test.ts)
- [scripts/verify-dingtalk-proxy-env-isolation.mjs](/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/verify-dingtalk-proxy-env-isolation.mjs)
