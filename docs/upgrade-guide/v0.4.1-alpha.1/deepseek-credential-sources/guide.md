---
kind: upgrade-guide
description: "Deepsleek keeps `@deepseek-ai/dsh-deepseek-auth` API-key-only and omits upstream's account sign-in, `registerSource()`, notifications, and chat-history export changes."
---

# DeepSeek authentication remains API-key-only in Deepsleek

English | [中文](guide.zh.md)

## Change

Upstream `0.4.1-alpha.1` decoupled its account sign-in service from `@deepseek-ai/dsh-deepseek-auth` by adding `registerSource()` and `deepseek-auth/sources-changed`, and split account notifications and chat-history export requests out of the account package.

Deepsleek omits those upstream account, notification, chat-history export, and notification UI packages and keeps `@deepseek-ai/dsh-deepseek-auth` API-key-only. It does not expose `registerSource()` or emit `deepseek-auth/sources-changed`.

## Migration

1. No migration is required in Deepsleek. Continue authorizing DeepSeek API-key requests through `ctx.deepseekAuth.authorize()`.
2. Do not call `ctx.deepseekAuth.registerSource()` or subscribe to `deepseek-auth/sources-changed`.
