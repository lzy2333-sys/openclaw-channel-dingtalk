# DingTalk OpenClaw Main Callback Bridge Fix Report

## 1. 是否完成

已完成最小修复。

## 2. 修改文件

- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/dingtalk-test-one-channel-from-openclaw.mjs`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/dingtalk-stream-monitor.mjs`

## 3. 问题定位

旧版 `scripts/dingtalk-test-one-channel-from-openclaw.mjs` 和已成功的 `scripts/dingtalk-robot-callback-official-smoke.mjs` 不走同一条最小 callback 路径。

主要差异：

- 没有进程内 proxy bypass
- 同时挂了 `EVENT:*` 和 `TOPIC_CARD`
- 没有 `getEndpoint` / `_connect` / websocket open 诊断
- callback 状态输出不足，难以区分“上游没推送”和“本地未就绪”

## 4. 本次修复

主测试脚本已对齐 official smoke 的成功路径：

- 启动即清理代理环境变量
- 只注册 `CALLBACK:/v1.0/im/bot/messages/get`
- ACK 统一使用 `socketCallBackResponse(messageId, { success: true })`
- 增加 `getEndpointSucceeded`
- 增加 `websocketOpen`
- 增加 `connected`
- 增加 `registered`
- 增加 `callbackTopic`
- 增加 `callbackReceived`
- 增加 `callbackAcked`
- 增加 `lastTopic`
- 增加 `lastMessageId` 脱敏
- 增加 `rawCallbackKeys`
- 启动时探测其他 DingTalk Stream 进程并发出提示

`scripts/dingtalk-stream-monitor.mjs` 只补了最小 proxy bypass 和启动诊断，不改原有主 monitor callback 逻辑。

## 5. 是否修改 openclaw.json

没有。

## 6. 是否修改 AI 回复逻辑

没有。

## 7. 是否发送任何消息

没有。

## 8. 是否输出任何密钥

没有。`clientSecret`、token、ticket、完整 endpoint、webhook、cookie 都未输出。

## 9. 验收命令

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src
node scripts/dingtalk-test-one-channel-from-openclaw.mjs --channel studio --duration 180
```

看到：

- `getEndpoint succeeded`
- `websocket open`
- `connected: true`

后，再由手机端给 `studio` 私聊发送：

`ping-studio-test`

通过条件：

- `callbackReceived > 0`
- `callbackAcked > 0`

## 10. 如果仍然不行，和 official smoke 最大差异

本次已把主测试脚本对齐到 official smoke 的最小 callback 路径。  
如果你在同一时间窗口里用手机端发消息，主测试脚本仍然收不到，而 official smoke 能收到，那么剩余最大差异只会是运行时环境差异：

- 同一 `clientId` 仍有其他 Stream 进程抢占
- 实际测试时手机端发消息窗口不一致
- 运行脚本的 shell 环境不同

代码路径上的关键差异已经去掉。
