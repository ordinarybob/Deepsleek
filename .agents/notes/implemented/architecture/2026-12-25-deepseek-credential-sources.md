# Agent Note: DeepSeek credential sources in Deepsleek

Status: implemented

English | [中文](2026-12-25-deepseek-credential-sources.zh.md)

## Problem

Upstream `0.4.1-alpha.1` reversed the dependency between its account sign-in package and `@deepseek-ai/dsh-deepseek-auth` by adding `registerSource()` and `deepseek-auth/sources-changed`, and moved notification and chat-history export requests out of the account package.

## Decision

Deepsleek omits upstream's account sign-in, account notification, chat-history export, and notification UI packages, and keeps `@deepseek-ai/dsh-deepseek-auth` API-key-only. It does not implement `registerSource()` or emit `deepseek-auth/sources-changed`. See [DeepSeek request authentication](2026-11-10-deepseek-request-authentication.md) for the base route rules and the [upgrade guide](../../../../docs/upgrade-guide/v0.4.1-alpha.1/deepseek-credential-sources/guide.md) for details.

## Alternatives considered

**Implementing `registerSource()` in an API-key-only fork.** Adds unused registration plumbing and event surface with no bundled account source in Deepsleek.

## Consequences

`@deepseek-ai/dsh-deepseek-auth` stays small and API-key-only, with no account sign-in, notification, or export coupling.
