# DingTalk Event Stream Verify Fix Report

## 1. 是否完成

已完成。

- 新增了专门用于钉钉开发者后台 `开发配置 -> 事件订阅 -> Stream模式推送 -> 已完成接入，验证连接通道` 的只读诊断脚本。
- 未修改 OpenClaw 主业务链路。
- 未修改 AI 回复逻辑。
- 未修改登录逻辑。

## 2. 新增脚本路径

`/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/dingtalk-event-stream-verify.mjs`

## 3. 现有脚本 / 主链路 / SDK 用法检查结论

### 3.1 `scripts/dingtalk-robot-callback-smoke.mjs`

该脚本只注册了机器人 CALLBACK topic：

- `TOPIC_ROBOT = /v1.0/im/bot/messages/get`

用途更偏向：

- 用户私聊机器人
- 群聊 `@机器人`
- 观察机器人消息 callback

它不注册 SDK 的 `registerAllEventListener()`，因此不能证明“事件订阅页面的 Stream 通道验证”一定可用。

### 3.2 monitor / gateway 的 Stream 初始化方式

本地代码检查结果：

- `scripts/dingtalk-stream-monitor.mjs`：只注册 `TOPIC_ROBOT`
- `src/channel.ts` gateway 主链路：注册 `TOPIC_ROBOT` 和 `TOPIC_CARD`
- 两者都没有注册 `registerAllEventListener()`

结论：

- 现有主链路主要覆盖机器人 CALLBACK 和卡片 CALLBACK。
- 不覆盖钉钉“事件订阅验证”更相关的 EVENT 接收链路。

### 3.3 SDK 能力判断

基于本地已安装 `dingtalk-stream@2.1.5`：

- 支持 `registerAllEventListener(onEventReceived)` 用于接收 `EVENT`
- 支持 `registerCallbackListener(topic, callback)` 用于接收 `CALLBACK`
- 默认 `subscriptions` 含 `EVENT:*`
- 额外注册 callback listener 时，会把对应 CALLBACK topic 加入 subscriptions

SDK 内部行为：

- `onEvent()` 会调用 `registerAllEventListener()` 提供的 handler
- handler 返回值会被 SDK 自动封装为 EVENT ACK 回包
- `onCallback()` 需要显式调用 `socketCallBackResponse(messageId, payload)` ACK

## 4. 新 verify 脚本做了什么

新脚本同时注册：

1. `registerAllEventListener()`  
   用于接收钉钉后台验证期间可能推送的 EVENT，并返回最小 ACK。

2. `registerCallbackListener(TOPIC_ROBOT, ...)`  
   仅用于诊断“是否只有机器人 CALLBACK 通了”。

3. `registerCallbackListener(TOPIC_CARD, ...)`  
   仅用于诊断“是否有卡片 CALLBACK 流量”。

因此它能区分：

- EVENT 没通
- CALLBACK 通了但 EVENT 没通
- Stream 根本没连上

## 5. 是否只保持连接即可完成验证

不能只凭本地代码绝对确认。

但从当前 SDK 设计和现有脚本差异看，更合理的判断是：

- 钉钉“事件订阅”页面的 Stream 通道验证，更依赖 EVENT 链路可达；
- 仅保持连接且只监听机器人 CALLBACK，证据不足；
- 因此新增脚本必须注册 `registerAllEventListener()` 才有诊断价值。

## 6. 输出约束

已满足：

- 输出 `channel`
- 输出 `name`
- 输出脱敏 `clientId`
- 输出 `robotCode`
- 输出 `stream connected / disconnected`
- 输出 `socket error`
- 输出 `reconnect`
- 输出 `uptime`
- 输出 `是否收到任何 event callback`
- 输出 `last event topic`
- 输出 `last messageId`

未输出：

- `clientSecret`
- `accessToken`
- `refreshToken`
- `webhook`
- `cookie`
- 任意完整密钥

## 7. 本地自检结果

执行：

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src
node scripts/dingtalk-event-stream-verify.mjs --channel studio --duration 5 --summary-every 5
```

结果：

- `stream connected`
- 订阅模式包含：
  - `EVENT:*`
  - `CALLBACK:/v1.0/im/bot/messages/get`
  - `CALLBACK:/v1.0/card/instances/callback`
- 5 秒窗口内未收到 EVENT 或 CALLBACK

这说明：

- `studio` 的 `clientId/clientSecret` 至少足以建立 Stream 连接
- 但没有人工在钉钉后台点击“验证连接通道”，所以这次本地自检不能替代后台验证

## 8. 是否修改主链路

没有。

本次只新增独立脚本和报告，未修改：

- `src/channel.ts`
- `src/inbound-handler.ts`
- OpenClaw 主业务逻辑
- AI 回复逻辑
- 登录逻辑

## 9. 验证命令

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src
node scripts/dingtalk-event-stream-verify.mjs --channel studio --duration 600 --summary-every 30
```

## 10. 你在钉钉后台的操作时机

页面路径：

- `studio 应用`
- `开发配置`
- `事件订阅`

操作时机：

1. 先在终端确认脚本已经打印：
   - `starting event stream verify`
   - `stream connected`

2. 保持脚本继续运行，不要关闭终端。

3. 然后立刻在钉钉后台点击：
   - `已完成接入，验证连接通道`

4. 如果验证成功，再点击保存。

## 11. 如果验证仍失败，脚本能帮助判断什么

### 情况 A：脚本根本没 `stream connected`

更像：

- `clientId/clientSecret` 不匹配
- 连接到错误应用
- 该 channel 配置本身不对

### 情况 B：脚本 `stream connected`，但点击验证后 `eventCallbacksReceived = 0`

更像：

- 事件订阅页面验证需要 EVENT 流量，但钉钉侧没有向当前连接推送 EVENT
- 当前应用的“事件订阅 Stream 能力”没有对这个 app/version 生效
- 你连接到的是正确机器人应用，但不是当前事件订阅页面实际验证的那个应用实例

### 情况 C：点击验证后只出现 CALLBACK，没有 EVENT

更像：

- 机器人 Stream 通了
- 但事件订阅页面需要的 EVENT 验证链路没通

## 12. 本次改动文件

- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/dingtalk-event-stream-verify.mjs`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/DINGTALK_EVENT_STREAM_VERIFY_FIX_REPORT.md`

