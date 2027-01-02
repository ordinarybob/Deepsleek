# Agent Note: DeepSeek LLM API request extensions

Status: implemented

English | [中文](2026-08-21-deepseek-llm-api-request-extensions.zh.md)

## Problem

Plugins can contribute fields and headers that only a DeepSeek-compatible endpoint understands. Adding them to `GenerateOptions` or `ctx.llm` would expose provider-specific rules to every adapter. Uploading a Session log or a list of installed plugins would also disclose data beyond the messages the user asks the adapter to send.

## Decision

The [request extension registry](../../../../packages/llm/deepseek-llm-api-extensions/README.md) assigns each field or header to one plugin registration. The base bundle mounts the registry to preserve the plugin API. It registers no Session-log or plugin-inventory contributors.

The [Messages adapter](../../../../packages/llm/llm-deepseek/README.md) passes the serialized message body, destination hostname, cancellation signal and available request identity to field providers. It rejects collisions with base fields before sending. A successful HTTP response starts the captured acceptance callbacks once, even when the stream later fails. A failed request cannot acknowledge a field. Recorded replay exercises acceptance with synthetic data before the first recorded chunk.

## Alternatives considered

**Expose fields through the provider-neutral interface.** Other adapters would have to interpret or ignore these fields and their acceptance rules.

**Build contributors into the adapter.** This would couple transport to plugin discovery and Session storage. The registry lets a composition choose its contributors independently and release them on plugin removal.

## Consequences

Extension fields travel outside the model messages. A plugin that contributes one is responsible for its contents and destination. Preparation errors omit the failing provider. If the combined body cannot be serialized, the adapter sends the base body and skips acceptance. An acceptance error does not turn a successful HTTP response into a failed request.

Historical `session-log-deepseek/delivery-accepted` events remain readable. Reading them neither initiates a transfer nor creates an upload cursor.

## Verification

Registry tests cover duplicate registration, disposal, cancellation, isolated field values and a single settlement for concurrent acceptance. Adapter and replay tests exercise field conflicts, transport failures, non-success responses and acceptance before a stream failure.
