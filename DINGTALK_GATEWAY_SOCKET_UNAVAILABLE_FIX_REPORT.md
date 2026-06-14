# DingTalk Gateway Socket Unavailable Fix Report

## 1. 是否完成

已完成正式主链路修复，并完成 `openclaw gateway` 实测启动验证。

## 2. 修改文件

- `/home/linziyao/.openclaw/extensions/dingtalk-src/src/connection-manager.ts`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/src/channel.ts`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/dist/index.js`

## 3. 问题根因

正式 gateway 运行时实际加载的是：

- `~/.openclaw/extensions/dingtalk-src/dist/index.js`

不是直接运行 `src/*.ts`。

真正报错点在 `ConnectionManager.waitForSocketOpen()`：

- `connect()` 刚返回就立即读取 `client.socket`
- 如果当下 `socket` 还没挂到 client 上，就立刻抛：
  - `Socket unavailable after connect`

但同一 SDK 在以下脚本里已验证成功：

- `scripts/dingtalk-robot-callback-official-smoke.mjs`
- `scripts/dingtalk-test-one-channel-from-openclaw.mjs`
- `scripts/dingtalk-stream-monitor.mjs`

它们都没有把“`connect()` 返回后 `socket` 字段暂时不可读”直接当成失败。

## 4. 本次修复

### 4.1 readiness 判定修复

把正式主链路从“硬依赖 `socket` 立即存在”改成“宽容等待 ready 信号”：

- 如果 `client.connected === true`，直接视为 ready
- 如果 `socket` 还没出现，短轮询等待
- 如果 `socket.readyState === 1`，视为 ready
- 超时后才报：
  - `Socket readiness timeout after connect`

不再因为 `socket` 字段在 `connect()` 返回瞬间为空就立即断线。

### 4.2 正式 gateway 对齐 smoke 路径

在正式 DingTalk gateway 路径补齐了：

- stream 进程级 proxy bypass
- `getEndpoint succeeded` 日志
- `connect() returned connected=... registered=...` 日志
- websocket `open/close/error` 诊断日志
- callback 收到与 ACK 的正式日志

### 4.3 runtime 生效路径修复

由于 OpenClaw 实际跑的是 `dist/index.js`，本次把同样的最小修复同步到了运行时代码。

## 5. 是否修改 openclaw.json

没有。

## 6. 是否修改 AI 回复逻辑

没有。

## 7. 是否发送任何消息

没有。

## 8. 是否输出任何密钥

没有。`clientSecret`、token、ticket、完整 endpoint、webhook、cookie 都未输出。

## 9. 实测结果

验收命令：

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src
openclaw gateway
```

本次实际观察到：

- `studio` 不再反复出现 `Socket unavailable after connect`
- 出现了新的正式日志：
  - `Cleared stream proxy env keys: ...`
  - `[studio] DingTalk Stream getEndpoint succeeded ...`
  - `[studio] DingTalk Stream connect() returned connected=true registered=false callbackTopic=/v1.0/im/bot/messages/get`
  - `[studio] DingTalk Stream client connected successfully`

而且不只是 `studio`，`default/radar/archer/compass/signal/life` 也都通过了同样的连接阶段。

## 10. 本次未执行的步骤

本次没有在 gateway 运行窗口内再手动从手机端发送：

- `hello studio gateway`

因此这次报告能确认的是：

- 正式 gateway 的 DingTalk Stream 连接层已恢复

但还没有在正式 gateway 进程里补做一次“收到 studio callback -> ACK -> AI 回复”的完整人工闭环。

## 11. 下一步判断

你现在可以再次运行：

```bash
openclaw gateway
```

然后手机端给 `studio` 私聊发送：

`hello studio gateway`

如果日志里出现：

- `DingTalk callback received`
- `DingTalk callback ACK sent`

但仍然没有 AI 回复，那么下一层问题就已经不在 DingTalk Stream callback，而在：

- OpenClaw host runtime / provider
- 或 `inbound-handler` 后续 dispatch
- 或 `send-service` 回复发送层

不应再归因到 DingTalk Stream 连接逻辑。
