# DingTalk Studio Real Send One Message Report

## 1. 是否真实发送

是。

本次已真实发送 1 条测试消息，且只发送了 1 次，没有循环重试。

消息内容：

`studio outbound real smoke test from OpenClaw`

## 2. 使用的发送方式

`工作通知/应用触达(userIds)`

说明：

- 本次使用 `userId` 单发。
- 发送接口是：
  - `POST /v1.0/robot/oToMessages/batchSend`
- 目标不是群发，不是群聊，不是未知用户。

## 3. 目标类型

`userId`

目标来源：

- `/home/linziyao/.openclaw/agents/studio/sessions/dingtalk-state/targets.directory.account-c3R1ZGlv.json`

确认依据：

- `currentDisplayName = 林子尧`
- `staffId` 存在
- `studio` 本地状态里该用户已有 direct 相关历史记录

为避免泄露，只记录脱敏目标：

- `555123...3006`

## 4. 返回结果

- `errcode = 0`
- `errmsg = OK`
- `requestId = A2C916E1-AB34-7E99-8633-E2DB30F5F39C`
- `messageId = ZYfolq+Lk0bCeXm956g4GnnLleVKgLHYn8Jtk1nIE0M=`
- `httpStatus = 200`

## 5. 是否修改主链路

没有。

未修改：

- OpenClaw 主业务
- AI 回复逻辑
- monitor / gateway
- 机器人正式业务代码

## 6. 是否修改 openclaw.json

没有。

## 7. 是否输出任何密钥

没有。

未输出：

- `clientSecret`
- `accessToken`
- `refreshToken`
- `ticket`
- 完整 `endpoint`
- `webhook`
- `cookie`
- 任何完整密钥

## 8. 本次发送能验证什么

可以验证：

1. `studio` 当前 `clientId/clientSecret/robotCode` 已可用于真实 outbound 发送。
2. `studio` 对“林子尧”这个已确认 `userId` 的单发应用触达能力是可用的。
3. 代理绕过后，本地到钉钉 API 的 outbound 调用链路是通的。

## 9. 本次发送不能验证什么

不能直接验证：

1. 手机端一定能在“机器人私聊入口”看到 `studio`
2. 机器人 inbound callback 是否已经恢复
3. 机器人单聊会话入口是否可见
4. 群内 `@studio` 的 callback 是否正常

原因：

- 本次发送走的是 `userId` 单发触达能力
- 它证明 outbound 可达
- 但不等于机器人单聊入口或 inbound callback 链路已恢复

## 10. 关键判断

如果这次发送成功，但你手机端仍收不到：

- 更像是 `studio` 的应用可见范围、工作台入口、账号组织范围或终端会话入口问题

如果这次发送能收到，但机器人单聊 callback 仍然是 0：

- 说明 outbound 应用触达可达
- 但机器人单聊 / inbound callback 仍需继续排查：
  - 机器人会话入口
  - 机器人实例可见范围
  - 手机端实际聊天对象
  - 群里添加的是否是应用机器人

## 11. 本次新增文件

- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/dingtalk-studio-send-real-one-message.mjs`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/DINGTALK_STUDIO_REAL_SEND_ONE_MESSAGE_REPORT.md`

