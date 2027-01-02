---
kind: upgrade-guide
description: "Deepsleek 移除了上游 `deepseek-search-api` 默认偏好，未配置的网页搜索保持中立，并保留可选的 `WebSearchRequest.llmProvider`。"
---

# Deepsleek 中未配置的网页搜索保持中立

[English](guide.md) | 中文

## 变更

上游 `0.4.1-alpha.1` 在未设置 `web.searchProvider` 时增加了固定偏好 `deepseek-search-api`，并移除了 `WebSearchRequest.llmProvider`。

Deepsleek 移除了上游 DeepSeek 搜索与抓取 API 包，并移除了该默认偏好：未配置提供方时，`ctx.web` 仅在恰好有一个可用提供方注册时自动选择，否则报告 `WEB_PROVIDER_UNAVAILABLE` 或 `WEB_PROVIDER_AMBIGUOUS`。为兼容 Deepsleek 的提供方契约，`@deepseek-ai/dsh-web` 保留可选的 `WebSearchRequest.llmProvider`。

## 迁移

1. 在「网页搜索与获取」设置页、`@deepseek-ai/dsh-web` 配置（`searchProvider`）或通过 `DSH_WEB_SEARCH_PROVIDER` 配置你选择的搜索提供方（如 Exa 或 Perplexity）。
2. 调用 `ctx.web.search()` 时可省略 `llmProvider`，也可在自定义提供方需要时继续传入。
