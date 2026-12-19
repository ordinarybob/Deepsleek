# Official DeepSeek LLM API wire extensions

English | [中文](deepseek-llm-api-wire-extensions.zh.md)

This reference describes the HTTP headers and optional JSON fields that the [DeepSeek adapter](../packages/llm/llm-deepseek/README.md) adds to `deepseek-official` Messages requests. The `llm-pi-ai` adapter does not use this extension registry.

The request goes to the endpoint selected by `baseURL` or `DEEPSEEK_BASE_URL`, including a configured gateway. A key alone does not select an endpoint. The extensions stay outside `messages`, system prompts and tool schemas, so they do not change the model-visible prefix.

## Wire namespaces and versioning

| Location | Naming | Examples |
|---|---|---|
| HTTP field names | Lowercase kebab-case, matched case-insensitively | `user-agent`, `x-deepseek-harness-session-id` |
| Request-body extension fields | Snake case with the reserved `dsh_` prefix | None registered by the shipped composition |

Each body extension owns its `version` independently. A version applies only to the object that contains it; no compatibility or ordering relationship exists between versions of different fields. JSON member order is not part of the protocol.

The [extension registry](../packages/llm/deepseek-llm-api-extensions/README.md) allows one provider per top-level field. It rejects duplicate, empty and whitespace-padded names. A collision with a base request field fails before dispatch. Plugin headers start with `x-deepseek-harness-` followed by hyphen-separated lowercase ASCII letters and digits. The registry reserves the suffixes `session-id`, `compact` and `user-id`. The adapter sends no `user-id` header. Header values must contain visible ASCII, with spaces and tabs allowed only between visible characters. The request omits invalid values.

## Request headers

| Header | Presence | Value |
|---|---|---|
| `user-agent` | Every provider HTTP request, including Files API operations | Application identity in `product/version (+url)` form. The default product is `deepseek-harness`. An explicit `DSH_USER_AGENT_SUFFIX` adds a product token after the comment. |
| `x-deepseek-harness-session-id` | Model requests carrying a Session id | The exact request `sessionId` string |
| `x-deepseek-harness-compact` | Model requests whose purpose is `compaction` | The literal string `1` |

A missing credential or endpoint prevents dispatch. Requests without a Session omit the Session header. Title generation and automatic review add no purpose header.

## Body-extension transaction

The adapter serializes the complete base body, including the exact `messages`, before it asks registered providers to prepare fields. A provider receives that immutable body, the destination hostname, the request cancellation signal, and optional `sessionId` and auxiliary-call `purpose`. Returning `undefined` omits that provider's field for the request.

Prepared JSON values are detached from provider-owned state, merged as top-level siblings of the base fields, and serialized in the same HTTP body. A contributor whose preparation fails is omitted from that request, with only its first failure logged, while the other fields are still sent; a field that collides with a base field prevents the request. If the merged body fails to serialize, the adapter sends the base body without any extension field, skips the acceptance transaction so contributors resend their state on a later request, and logs the omitted field names. A composition without the registry sends the unextended base body.

After the configured endpoint returns HTTP 2xx, the adapter runs the prepared `accept()` transaction before reading the SSE response body. Transport failures and non-2xx responses do not accept any contribution. An acceptance failure is logged and does not fail the model request; the contributor resends its unaccepted state on a later request. Acceptance records endpoint-level HTTP success; it does not assert that an SSE stream completed or that the endpoint persisted an extension.

The shipped composition registers no request-body extensions. It sends neither a Session log nor a package inventory.

## Exposure and receiver requirements

The selected endpoint sees the application identity and any explicit suffix. The launcher omits the profile name by default. Requests with a Session id send it separately in `x-deepseek-harness-session-id` for continuity. When plugins contribute fields, receivers identify each field by name and version. The base request remains usable without any contribution. An absent field means that contribution did not apply to this request.
