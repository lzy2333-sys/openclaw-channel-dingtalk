# DingTalk Event Stream Official Smoke Report

## 1. 是否完成

已完成。

完成项：

- 新增严格按官方 Stream 事件订阅接入风格编写的独立脚本。
- 脚本只订阅 `EVENT:*`。
- 脚本注册 `registerAllEventListener(() => ({ status: EventAck.SUCCESS }))`。
- 脚本显式跟踪 `SYSTEM CONNECTED` / `SYSTEM REGISTERED` / `KEEPALIVE` / `disconnect`。
- 修正了旧脚本的误导性 readiness 输出。

未做：

- 未修改 OpenClaw 主业务。
- 未修改 AI 回复逻辑。
- 未修改正式 monitor / gateway。
- 未修改 `openclaw.json`。

## 2. 新增脚本路径

`/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/dingtalk-event-stream-official-smoke.mjs`

## 3. 旧脚本为什么会误导

旧脚本 `scripts/dingtalk-event-stream-verify.mjs` 的问题不在于它“写错了 EVENT 监听”，而在于它把 SDK `connect()` 的返回近似当成了“Stream 已可验证”。

本地 SDK `dingtalk-stream@v2.1.5` 的关键行为是：

- `connect()` 内部会调用 `getEndpoint()` 和 `_connect()`
- 但 `connect()` 自己会吞掉错误并安排重试
- 因此 `await client.connect()` 返回，不等于：
  - WebSocket 已 open
  - 收到 `SYSTEM CONNECTED`
  - 收到 `SYSTEM REGISTERED`

旧脚本此前的“stream connected”其实只是：

- `connect()` 返回了

它并不能证明：

- `client.connected === true`
- `client.registered === true`

所以旧脚本已修正为：

- 不再输出那组容易被误认为 readiness 的 `connected/registered` 结论
- 明确标注“diagnostic only”

## 4. 新脚本的官方风格

新脚本遵循当前本地 SDK 的官方最小事件订阅模式：

- `DWClient`
- `EventAck`
- `registerAllEventListener`
- `connect`

并且只保留：

- `subscriptions = ["EVENT:*"]`

没有注册：

- 机器人 callback
- 卡片 callback

## 5. 本地排查出的真实问题顺序

### 5.1 第一层问题：系统代理导致事件订阅脚本请求异常

首次纯 `EVENT:*` 请求 `getEndpoint` 时，返回：

- `HTTP 400`
- body 片段：`The plain HTTP request was sent to HTTPS port`

这说明当前终端环境里的代理变量会干扰 SDK 请求。

脚本已做的最小修复：

- 仅在这个独立脚本进程内清除
  - `HTTP_PROXY`
  - `HTTPS_PROXY`
  - `ALL_PROXY`
  - 小写同名变量

不影响主链路。

### 5.2 第二层问题：绕过代理后，事件订阅鉴权仍失败

代理绕过后，同一脚本的 `getEndpoint` 返回：

- `HTTP 401`
- `code=authFailed`
- `message=鉴权失败`

这发生在：

- 申请 Stream endpoint 的 HTTP 阶段

还没进入：

- WebSocket open
- `SYSTEM CONNECTED`
- `SYSTEM REGISTERED`

因此当前结论非常明确：

- 不是“已连接但没 REGISTERED”
- 而是“连事件订阅 Stream endpoint 都没申请成功”

## 6. 本次本地自检结果

执行：

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src
node scripts/dingtalk-event-stream-official-smoke.mjs --channel studio --duration 15 --summary-every 5
```

关键结果：

- SDK：`dingtalk-stream@v2.1.5`
- subscriptions：只有 `EVENT:*`
- 代理绕过前：环境里所有 `HTTP(S)_PROXY/ALL_PROXY` 都是 `set`
- 代理绕过后：
  - `getEndpoint failed`
  - `status=401`
  - `code=authFailed`
  - `message=鉴权失败`
- `websocketOpenCount = 0`
- `systemConnectedCount = 0`
- `systemRegisteredCount = 0`

## 7. 新脚本是否等到了 SYSTEM REGISTERED

没有。

当前状态是：

- 没有 WebSocket open
- 没有 `SYSTEM CONNECTED`
- 没有 `SYSTEM REGISTERED`

原因不是等待不够，而是前置的 `getEndpoint` 鉴权已经失败。

## 8. 这对钉钉后台验证按钮意味着什么

现在不要点击钉钉后台“验证连接通道”。

只有在新脚本明确出现以下任一信号后，才应该点击：

- `SYSTEM REGISTERED`
- summary 里 `registered: true`

当前既没有 `SYSTEM REGISTERED`，也没有 `registered: true`，所以现在点击后台验证只会继续失败。

## 9. 对“事件订阅验证失败”的最可能解释

基于这次排查，最可能原因按优先级排序如下：

1. 当前 `studio` 应用用于事件订阅的 `clientId/clientSecret` 与后台实际生效凭据不匹配。
2. `studio` 应用的事件订阅能力尚未对当前凭据生效，导致 `EVENT:*` 的 Stream endpoint 开启请求直接鉴权失败。
3. 之前“机器人 Stream 能连”的判断来自旧脚本的假阳性，不足以证明当前密钥真的能通过 Stream gateway 鉴权。

## 10. 验收命令

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src
node scripts/dingtalk-event-stream-official-smoke.mjs --channel studio --duration 600 --summary-every 10
```

## 11. 什么时候点击钉钉后台验证按钮

页面：

- `studio 应用 -> 开发配置 -> 事件订阅 -> Stream模式推送`

时机：

1. 先运行上面的脚本。
2. 观察终端。
3. 只有当终端明确出现：
   - `SYSTEM REGISTERED`
   - 或 summary 中 `registered: true`
4. 这时再点击：
   - `已完成接入，验证连接通道`

如果终端还停留在：

- `getEndpoint failed`
- `connected: false`
- `registered: false`

则不要点击。

## 12. 本次修改文件

- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/dingtalk-event-stream-official-smoke.mjs`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/dingtalk-event-stream-verify.mjs`
- `/home/linziyao/.openclaw/extensions/dingtalk-src/DINGTALK_EVENT_STREAM_OFFICIAL_SMOKE_REPORT.md`

