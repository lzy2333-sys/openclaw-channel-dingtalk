# DingTalk Studio Inbound Visibility Audit Report

## 1. 是否完成

已完成只读对照排查。

## 2. 新增脚本路径

`/home/linziyao/.openclaw/extensions/dingtalk-src/scripts/dingtalk-studio-inbound-visibility-audit.mjs`

## 3. 报告路径

`/home/linziyao/.openclaw/extensions/dingtalk-src/DINGTALK_STUDIO_INBOUND_VISIBILITY_AUDIT_REPORT.md`

## 4. 是否修改主链路

没有。只新增只读审计脚本和本报告。

## 5. 是否修改 openclaw.json

没有。

## 6. 是否发送任何消息

没有。

## 7. 是否输出任何密钥

没有。`clientSecret`、`accessToken`、`ticket`、完整 endpoint、webhook、cookie 都未输出。

## 8. 排查范围

- 本地 channel 配置对照：`studio` vs baseline
- token 获取验证：`studio` vs baseline
- 应用可见范围 / 用户可见应用列表 API 只读探测
- 本地状态目录对照：targets.directory / messages.context
- `.env` / 环境变量覆盖排查

## 9. 关键结论

- `studio` 与 baseline 在本地配置结构上没有决定性差异，都是 `clientId + clientSecret` 模式，且都没有额外的 `agentId/appId/corpId/unifiedAppId` 字段。
- `studio` 与 baseline 都可以成功获取 token，说明当前凭据有效。
- 用当前权限查询“用户可见应用列表”和“应用可见范围”接口时，`studio` 与 baseline 都返回权限不足，而不是返回正常可见范围数据。
- 本地没有 `.env` 或进程环境变量覆盖 DingTalk 凭据，实际仍以 `openclaw.json` 为准。
- `studio` 的本地状态目录里存在历史 inbound 记录，说明它以前确实进入过 inbound callback 链路。当前问题更像钉钉后台可见范围 / 发布状态 / 机器人实例入口问题，而不是本地主链路代码突然不会收消息。

## 10. studio 与 baseline 最大差异

没有发现决定性的本地配置差异。

当前可观察到的主要差异不是本地配置，而是业务现象：

- baseline 机器人在手机端可搜索/可见
- `studio` 目前在手机端不可搜索
- `studio` outbound 工作通知可达你本人，但 inbound 机器人入口仍不可见

这更符合“应用对当前账号的工作台/机器人入口可见性有问题”，而不是“本地 SDK 注册错 topic”。

## 11. token 结果

- `studio` token：可获取
- baseline token：可获取
- 本次 baseline：`radar`

## 12. 可见范围 API 结果

当前凭据下，以下只读接口都未返回实际可见范围数据，而是提示权限不足：

- `GET /v1.0/microApp/users/{userId}/apps`
- `GET /v1.0/microApp/apps/visibleScopes`

因此：

- `studio` 可见范围是否包含当前 `userId`：无法由现有权限直接证明
- baseline 可见范围是否包含当前 `userId`：无法由现有权限直接证明

但这本身也是一个明确诊断结果：当前应用没有开通用于读取应用可见范围的管理权限。

本次实际返回：

- `studio` `GET /v1.0/microApp/users/{userId}/apps`：`403 Forbidden.AccessDenied.AccessTokenPermissionDenied`
- `studio` `GET /v1.0/microApp/apps/visibleScopes`：`403 Forbidden.AccessDenied.AccessTokenPermissionDenied`
- `radar` `GET /v1.0/microApp/users/{userId}/apps`：`403 Forbidden.AccessDenied.AccessTokenPermissionDenied`
- `radar` `GET /v1.0/microApp/apps/visibleScopes`：`403 Forbidden.AccessDenied.AccessTokenPermissionDenied`

## 13. 本地状态对照

- `studio` 本地 `targets.directory` 包含当前测试 `userId`
- `studio` 本地 `messages.context` 中存在历史 inbound 记录，当前统计为 `17` 条 inbound、`33` 条 outbound
- baseline 本地也存在当前测试 `userId` 的 target 记录
- baseline `radar` 的本地 `messages.context` 当前统计为 `1` 条 inbound

这说明当前测试账号至少曾与这些机器人发生过可识别的 DingTalk 会话或投递，不是完全陌生用户。

## 14. 最可能原因

最可能导致 `studio` 搜不到的原因：

- `studio` 应用当前发布版本的可见范围没有覆盖当前测试账号
- 或工作台入口/应用入口尚未对当前手机端账号生效
- 或机器人实例在群/私聊入口里仍停留在旧版本、旧可见状态

最可能导致 `callback=0` 的原因：

- 用户没有真正进入这个企业内部应用机器人的可见入口
- 因此用户消息没有进入 `CALLBACK:/v1.0/im/bot/messages/get`

## 15. 下一步应该在钉钉后台哪里修改

优先检查：

1. `studio 应用 -> 版本管理与发布 -> 可见范围`
2. `studio 应用 -> 版本管理与发布 -> 是否有待发布内容，如有则重新发布`
3. `studio 应用 -> 应用能力 -> 机器人 -> 是否启用`
4. `studio 应用 -> 应用能力 -> 机器人 -> 消息接收模式是否仍为 Stream`

然后在手机端核查：

1. 切换到正确企业组织
2. 在工作台中确认 `studio` 是否可见
3. 若群内已有旧 `studio` 机器人实例，先移除再重新添加应用机器人

## 16. 验收命令

```bash
cd /home/linziyao/.openclaw/extensions/dingtalk-src
node scripts/dingtalk-studio-inbound-visibility-audit.mjs --channel studio --baseline radar --user-id 555123375226233006
```
