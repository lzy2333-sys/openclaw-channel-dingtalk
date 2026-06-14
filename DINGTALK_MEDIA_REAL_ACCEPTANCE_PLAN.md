# DingTalk Media Real Acceptance Plan

## 1. 当前链路结论

当前钉钉视频附件发送链路已经覆盖本轮目标，结论如下：

- `MEDIA:` 已在 reply strategy 层被解析，正文与附件分离。
- 视频附件发送前会做本地文件校验，并复制到 `~/.openclaw/media/outbound/`。
- 正常媒体发送完成后，只要 `visibleVerified !== true`，就会继续触发一次 `strict_media_only_fallback`。
- 已存在人工复发入口 `resendLatestMediaAsAttachmentOnly`，可读取最近一次媒体记录并按纯附件模式重发。
- 本轮没有发现必须修改 studio prompt 或视频生成逻辑的缺口。

本轮补充的是验收证据，不是大改业务链路。

## 2. 已确认的发送流程

当前已确认的发送流程如下：

1. 最终回复里出现 `MEDIA:/abs/path/to/file.mp4`
2. `src/reply-media-directives.ts`
   - 解析 `MEDIA:` 行
   - 保留正文文本
   - 把附件路径提取为媒体列表
3. `src/reply-strategy-markdown.ts` / `src/reply-strategy-card.ts`
   - 正文继续按原逻辑发送
   - 媒体交给 `deliverMediaAttachments()`
4. `src/inbound-handler.ts`
   - 准备媒体输入
   - 识别 `video`
   - 先走一次正常媒体发送
   - 然后在未做客户端可见性确认时继续触发 strict fallback
5. `src/media-utils.ts`
   - 校验源文件存在
   - 校验 size > 0
   - 校验 `.mp4`
   - 校验 MIME 为 `video/mp4`
   - 复制到 outbound
   - 校验 outbound size 与 source 一致
   - 计算 sha256
6. `src/send-service.ts`
   - 记录发送日志
   - 记录最近一次媒体文件元数据
   - 支持 strict attachment-only resend

## 3. fallback 触发条件

当前 fallback 触发语义是：

- 正常媒体发送成功
- `visibleVerified !== true`

在当前实现里，视频发送路径默认没有真实客户端可见性回执，因此等价于：

- normal media 成功后，自动补发一次 `strict_media_only_fallback`

这满足本轮目标：

- 不再把 `deliverySucceeded=true` 误判成“用户一定可见”
- 在无真实可见性确认时，主动做第二次纯附件兜底

## 4. 人工复发入口使用方式

当前可用入口：

- message action: `resendLatestMediaAsAttachmentOnly`
- outbound method: `resendLatestMediaAsAttachmentOnly`

用途：

- 当用户反馈“钉钉里看不到附件”时，直接重发最近一次视频附件
- 重发模式固定为 `strict_media_only_fallback`

使用方式要点：

- 不需要改 studio prompt
- 不需要重新生成视频
- 不需要删除历史 outbound 文件
- 直接读取最近一次 `dingtalk-latest-media-attachment.json` 记录

## 5. 测试命令与结果

已执行：

```bash
pnpm test tests/unit/media-utils.test.ts tests/unit/send-service-media.test.ts tests/unit/inbound-handler.test.ts tests/unit/message-actions.test.ts
```

结果：

- `4 passed`
- `203 passed`

本轮确认覆盖的点：

- 正常 `MEDIA:` 下正文继续发送
- 视频发送前存在性校验
- 视频复制到 `~/.openclaw/media/outbound/`
- sha256 / sizeBytes 记录
- deliverySucceeded 记录
- returned ids 记录
- sendMode 记录
- `visibleVerified !== true` 时触发 fallback
- fallback 只发媒体，不重复正文
- `resendLatestMediaAsAttachmentOnly` 能读取最近一次记录并复发

## 6. type-check 是否通过；如失败，失败原因归类

已尝试执行：

```bash
pnpm type-check
```

结果：

- 未通过

失败原因归类：

- 仓库环境依赖问题
- 具体是 `openclaw/plugin-sdk/*` peer dependency 缺失，导致 TypeScript 无法解析这些模块

这不是本次钉钉媒体发送链路改动导致的问题，属于当前仓库本地依赖环境不完整。

## 7. 下一步真实钉钉人工验收步骤

这一步是本轮最关键的真实端到端验收。

### 验收目标

- 不只看 `deliverySucceeded`
- 要确认“用户在钉钉客户端里真实看得到附件”

### 建议步骤

1. 选用现有已生成视频：
   - `/home/linziyao/.openclaw/workspaces/studio/output/f871122f/douyin_hot_v4_boxfixed.mp4`
2. 在真实钉钉会话里触发一次包含 `MEDIA:` 的视频回复
3. 观察用户侧钉钉客户端是否出现两段可见内容：
   - 一条正常正文回复
   - 一条独立的纯附件消息
4. 确认纯附件消息是否能在客户端直接看到并点击附件
5. 如果第一次用户侧仍反馈“看不到附件”
   - 立即调用 `resendLatestMediaAsAttachmentOnly`
6. 再次观察用户侧是否出现独立纯附件消息
7. 对照插件日志，确认每次媒体发送都有：
   - `sourcePath`
   - `outboundPath`
   - `sizeBytes`
   - `sha256`
   - `deliverySucceeded`
   - `messageId / processQueryKey / outTrackId / cardInstanceId`
   - `sendMode`

### 人工验收通过标准

- 用户在真实钉钉客户端里能看到独立的纯附件消息
- 该附件消息可点击、可见、可下载或可播放
- 即使第一次 `deliverySucceeded=true` 但用户端不可见，手动复发入口仍可再次发出纯附件消息

## 8. 明确说明：本轮未修改 studio prompt，未修改视频生成逻辑

本轮工作范围严格限定在钉钉发送层 / outbound delivery 层。

明确未修改：

- studio prompt
- 视频生成逻辑
- 视频编辑/剪辑工具链
- 非钉钉扩展相关代码

本轮只补了：

- 发送链路覆盖检查
- 验收向测试补充
- 真实钉钉人工验收计划
