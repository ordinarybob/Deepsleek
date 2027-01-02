# Agent Note: Deepsleek 中的 DeepSeek 凭据来源

Status: implemented

[English](2026-12-25-deepseek-credential-sources.md) | 中文

## 问题

上游 `0.4.1-alpha.1` 通过新增 `registerSource()` 与 `deepseek-auth/sources-changed` 反转了账号登录包与 `@deepseek-ai/dsh-deepseek-auth` 之间的依赖方向，并将通知和聊天记录导出请求移出账号包。

## 决策

Deepsleek 移除了上游的账号登录、账号通知、聊天记录导出和通知界面包，保持 `@deepseek-ai/dsh-deepseek-auth` 仅支持 API 密钥，不实现 `registerSource()`，也不发出 `deepseek-auth/sources-changed`。基础路由规则见 [DeepSeek 请求鉴权](2026-11-10-deepseek-request-authentication.zh.md)，详情见[升级指南](../../../../docs/upgrade-guide/v0.4.1-alpha.1/deepseek-credential-sources/guide.zh.md)。

## 考虑过的替代方案

**在仅支持 API 密钥的分支中实现 `registerSource()`。** 在 Deepsleek 没有内置账号来源的情况下，只会增加未使用的注册代码和事件接口。

## 后果

`@deepseek-ai/dsh-deepseek-auth` 保持精简且仅支持 API 密钥，不耦合账号登录、通知或导出服务。
