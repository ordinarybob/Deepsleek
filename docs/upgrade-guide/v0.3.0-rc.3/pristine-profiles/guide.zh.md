---
kind: upgrade-guide
description: "切换到基于 Harness 0.3.0-rc.3 的 Deepsleek 时，配置模型端点并检查自定义插件层。"
---

# 将配置迁移到 Deepsleek

[English](guide.md) | 中文

## 变更

Deepsleek 沿用 0.2.1-rc.3 的 `dsh` 命令和配置目录结构。默认的 JSONL 会话无需转换。随附的配置移除了 DeepSeek 账号登录、聊天导入、托管搜索和语音服务、产品分析、会话上传、反馈和远程配置。桌面应用不会轮询更新源。默认关闭注册表探测。

准备配置时，程序会移除已停用的定时任务、智能体团队、个性化推荐、聊天导入和自动电脑操作插件包。移除这些插件包后，CLI 会检查名称恰好为 `headless` 的配置。如果仅剩 `base`、`web-app` 和 `headless` 且顺序一致，首次加载时就会移除 `web-app`。如果还有其他启用的插件包、配置使用自定义名称或由应用管理，则保留其余插件包选择。原来的自动电脑操作选项会迁移到 `ui-cua.enabled`。现在 macOS 和 Windows 上的 Web 和桌面端默认启用[自动电脑操作](../../v0.3.0-rc.2/cua-default-enabled/guide.zh.md)。

## 迁移

1. 在启动或导出配置之前，停止共用此主目录的所有 `dsh` 进程，包括桌面应用。备份 `$DSH_HOME`（默认为 `~/.dsh`），包括 `profiles/<name>/package.json`、各层的 `cordis.patch.yml` 和 `sessions/`。单独复制存放在其他位置的会话。可选的 [SQLite 存储升级](../../v0.2.3-alpha.2/sqlite-event-rows/guide.zh.md)不可逆。
2. 保留现有补丁。请勿传入 `--from-default-profile`，它会覆盖自定义配置。检查各配置目录下 `package.json` 中的 `link:` 依赖。对于链接到旧源码目录的插件，请在已构建的新源码目录中运行 `pnpm dsh plugin --profile <name> add ./packages/<group>/<plugin>`。移除加载上述服务的条目。若模型选择了 `deepseek-account`，请改用其他提供商。如需保持自动电脑操作关闭，请在启动前将 `ui-cua.enabled` 设为 `false`。
3. 如果使用 `deepseek-official`，请在 `llm-deepseek.baseURL` 中填写可信的 Messages 端点，或在进程环境或 `$DSH_HOME/.env` 中设置 `DEEPSEEK_BASE_URL`。CLI 会拒绝项目 `.env` 中的这个变量。请在启动环境中通过 `apiKeyEnv` 指定的变量（默认为 `DEEPSEEK_API_KEY`）提供密钥。Web、桌面端、`acp` 和 `sdk` 也支持托管凭据。`headless` 和 `sdk-minimal` 默认不加载凭据存储。
4. 在自定义 DeepSeek 模型中，将 `imageMaxBytes` 更名为 [`imageTargetBytes`](../../v0.2.2-rc.5/pi-image-resize-defaults/guide.zh.md)。pi-ai 的 `deepseek` 是另一条路由，需要在 `llm-pi-ai.providers.deepseek` 下或对应的提供商条目中单独指定 `baseURL`。
5. 如果自定义组合加载 `@deepseek-ai/dsh-llm-deepseek-api-key`，且未使用 `@deepseek-ai/dsh-base` 或 `@deepseek-ai/dsh-sdk-minimal`，请加入 [`@deepseek-ai/dsh-deepseek-auth`](../../../../packages/account/deepseek-auth/README.zh.md)，以便检查目标地址。`agent-loop` 插件会忽略 `config.agents`。请改在[应用插件](../../v0.2.3-alpha.4/declarative-agent-config/guide.zh.md)中调用 `ctx.agents.create()` 或 `ctx.agents.resume()`。
6. 从自定义的 `agent-team` 补丁中移除 `maxMembers`、`maxMessageBytes` 和 `disposalTimeoutMs`。在 `subagent` 上设置 `maxActiveSubagents`，限制整棵树内同时活跃的 subagent 数量，包括队友。在根会话的模型菜单中选择[使用智能体团队](../../v0.2.1-rc.3/team-mode-menu/guide.zh.md)。
7. 在已构建的源码目录中，为每个 CLI 配置运行 `pnpm dsh --profile <name> --dump-config`，检查覆盖项并查看标准错误输出中跳过的插件包。请通过桌面应用打开 `desktop` 配置。核对[可选功能](../../../user/guide/index.zh.md#optional-features)后发送一条测试提示。
8. 如果缺少审查器，先前启用了自动审查的会话会显示 `custom`。请在**插件**中启用**自动授权审查**或选择其他预设。在此之前，需要审查的操作须获得审批，无人值守且没有审批渠道的调用会被拒绝。
