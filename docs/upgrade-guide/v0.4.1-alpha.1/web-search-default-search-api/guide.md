---
kind: upgrade-guide
description: "Deepsleek strips upstream's `deepseek-search-api` preference, keeps unconfigured web search neutral, and retains optional `WebSearchRequest.llmProvider`."
---

# Unconfigured web search stays neutral in Deepsleek

English | [中文](guide.zh.md)

## Change

Upstream `0.4.1-alpha.1` added a fixed preference for `deepseek-search-api` when `web.searchProvider` is unset and removed `WebSearchRequest.llmProvider`.

Deepsleek omits the upstream DeepSeek Search and Fetch API packages and strips that preference: with no provider configured, `ctx.web` selects a search provider only when exactly one usable provider is registered, and otherwise fails with `WEB_PROVIDER_UNAVAILABLE` or `WEB_PROVIDER_AMBIGUOUS`. For compatibility with Deepsleek's provider contract, `@deepseek-ai/dsh-web` retains optional `WebSearchRequest.llmProvider`.

## Migration

1. Configure your chosen search provider (such as Exa or Perplexity) in **Web search and fetch** settings, in `@deepseek-ai/dsh-web` config (`searchProvider`), or via `DSH_WEB_SEARCH_PROVIDER`.
2. Callers may omit `llmProvider` from `ctx.web.search()` requests or keep passing it when needed by a custom provider.
