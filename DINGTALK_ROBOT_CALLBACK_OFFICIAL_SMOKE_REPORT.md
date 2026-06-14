# DingTalk Robot Callback Official Smoke Report

## 1. 是否完成

已完成。

完成项：

- 新增了只用于验证机器人消息 callback 的官方风格 smoke 脚本。
- 只注册了机器人消息 callback topic。
- 复用了代理绕过、`getEndpoint` 诊断、WebSocket open/close/error 诊断、安全脱敏和 SDK 版本输出。

未做：

- 未修改 OpenClaw 主业务。
- 未修改 AI 回复逻辑。
- 未修改 `openclaw.json`。
- 未修改 monitor / gateway。
- 未发送任何主动消息。

## 2. 新增脚本路径

`/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/dingtalk-robot-callback-official-smoke.mjs`

## 3. 订阅范围

新脚本只注册：

- `CALLBACK:/v1.0/im/bot/messages/get`

没有注册：

- `EVENT:*`
- `CALLBACK:/v1.0/card/instances/callback`
- 任何其他 topic

## 4. ACK 方式

脚本沿用当前本地 SDK `dingtalk-stream@v2.1.5` 对 callback 的现有 ACK 方式：

- `client.socketCallBackResponse(messageId, { success: true })`

本地 SDK 源码里该方法会发送 callback ACK 包装消息，因此这里继续沿用是合理的。

## 5. 本地自检结果

执行：

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src
node scripts/dingtalk-robot-callback-official-smoke.mjs --channel studio --duration 15 --summary-every 5
```

结果：

- SDK：`dingtalk-stream@v2.1.5`
- callback topic：`/v1.0/im/bot/messages/get`
- `getEndpoint succeeded = true`
- `websocket open = true`
- `connect() returned = true`
- `client.connected = true`
- `callbackMessagesReceived = 0`
- `callbacksAcked = 0`
- `callbacksAckFailed = 0`

## 6. 结果含义

当前可以明确区分两层：

### 6.1 已确认正常的部分

- `studio` 当前凭据可以成功申请机器人 callback 的 Stream endpoint
- WebSocket 可以建立
- 机器人 callback smoke 进程已在线等待消息

### 6.2 仍未确认的部分

- 手机端发给这个“真正的企业内部应用机器人”的消息，是否会被钉钉推到当前 callback topic

本次本地自检没有人工同步发送消息，所以 `callbackMessagesReceived = 0` 不能单独判定后台一定有问题。

## 7. 如果 60 秒仍然没有 callback，应优先排查什么

脚本内置的 60 秒排查项为：

1. `钉钉后台：应用能力 -> 机器人 是否保存`
2. `钉钉后台：版本管理与发布 是否已发布`
3. `钉钉后台：应用可见范围是否包含当前测试账号`
4. `手机端聊天对象是否就是这个企业内部应用机器人`
5. `群聊是否真正 @ 该机器人`
6. `群里添加的是应用机器人，不是普通群 webhook 机器人`
7. `是否需要把机器人从群里移除后重新添加`
8. `是否需要在手机端重新搜索并打开该应用机器人私聊窗口`

## 8. 最可能的下一步问题归类

现在 `getEndpoint` 和 WebSocket 都通了，所以如果手机端实测仍然 `callbackMessagesReceived = 0`，最可能不是本地脚本或 SDK 连不上，而是以下钉钉侧问题：

1. 当前手机端聊天对象不是这个 `studio` 企业内部应用机器人。
2. 应用机器人虽然保存了，但尚未在 `版本管理与发布` 正式发布。
3. 测试账号不在应用可见范围内。
4. 群里加的不是“应用机器人”，而是普通 webhook 机器人或错误对象。
5. 机器人能力变更后，群里旧机器人实例未刷新，需要移除后重新添加。
6. 手机端缓存旧会话，需要重新搜索并打开该应用机器人私聊窗口。

## 9. 验收命令

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src
node scripts/dingtalk-robot-callback-official-smoke.mjs --channel studio --duration 180 --summary-every 10
```

## 10. 验收动作

1. 先确认钉钉后台 `studio` 应用已经保存并发布。
2. 运行脚本。
3. 等终端出现：
   - `getEndpoint succeeded`
   - `websocket open`
   - `connected:true`
4. 然后手机端打开真正的 `studio` 企业内部应用机器人私聊窗口。
5. 私聊发送：
   - `ping-studio-official-smoke`
6. 如果群里测试，发送：
   - `@studio ping-studio-official-smoke`
7. 只有当终端出现：
   - `callbackMessagesReceived > 0`
8. 才算机器人消息 callback 链路验证通过。

## 11. 本次修改文件

- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/dingtalk-robot-callback-official-smoke.mjs`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/DINGTALK_ROBOT_CALLBACK_OFFICIAL_SMOKE_REPORT.md`

