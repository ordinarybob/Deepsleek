---
kind: upgrade-guide
description: "Deepsleek 保持 `@deepseek-ai/dsh-deepseek-auth` 仅支持 API 密钥，不包含上游的账号登录、`registerSource()`、通知与聊天记录导出变更。"
---

# Deepsleek 中 DeepSeek 鉴权服务保持仅支持 API 密钥

[English](guide.md) | 中文

## 变更

上游 `0.4.1-alpha.1` 通过新增 `registerSource()` 与 `deepseek-auth/sources-changed` 将账号登录服务与 `@deepseek-ai/dsh-deepseek-auth` 解耦，并将账号通知与聊天记录导出请求从账号包中拆出。

Deepsleek 移除了上游的账号、通知、聊天记录导出和通知界面包，保持 `@deepseek-ai/dsh-deepseek-auth` 仅支持 API 密钥，不提供 `registerSource()`，也不发出 `deepseek-auth/sources-changed`。

## 迁移

1. Deepsleek 无需迁移。继续通过 `ctx.deepseekAuth.authorize()` 为 DeepSeek API 密钥请求授权。
2. 请勿调用 `ctx.deepseekAuth.registerSource()` 或监听 `deepseek-auth/sources-changed`。
