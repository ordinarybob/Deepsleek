---
description: "DeepSeek API-key authentication, model discovery, and the official model listing."
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-deepseek-api-key

English | [中文](README.zh.md)

## Summary

Register authentication, model discovery, and the official model listing for `deepseek-official`. This plugin shares the [Messages transport](../llm-deepseek/README.md) and owns credential resolution, catalog availability, and model admission.

[`ctx.deepseekAuth`](../../account/deepseek-auth/README.md) supplies `x-api-key` for Messages, Files and model listings only at the configured origin. A key alone never selects a destination.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

<a id="use-this-package"></a>
## Use this package

Set `baseURL` or `$DEEPSEEK_BASE_URL` to a Messages-compatible endpoint. The configured value takes precedence. The provider directory reports the missing endpoint until one is supplied. Without an endpoint an API key enables offline catalog discovery, and requests fail locally with `INVALID_CONFIG`.

`apiKeyEnv` defaults to `DEEPSEEK_API_KEY`. [Credential helpers](../../credentials/credentials/README.md) use the credential store when mounted, otherwise the launch environment. A missing key hides the models and yields `MISSING_CREDENTIAL` on a configured route. An unusable key yields `INVALID_CREDENTIAL` with the settings namespace and reference. Key changes take effect on the next lookup.

```yaml
- name: '@deepseek-ai/dsh-deepseek-auth'
- id: llm-deepseek
  name: '@deepseek-ai/dsh-llm-deepseek-api-key'
  config:
    baseURL: https://gateway.example/anthropic
    reasoningEffort: high
    apiKeyEnv: DEEPSEEK_API_KEY
```

Each request captures the endpoint and key reference together. Settings changes apply to later requests. For a different origin or a URL with embedded credentials the service releases no key and skips the credential lookup.

`models` is an independently configurable catalog for this provider; defaults and protocol capabilities come from the shared transport. While `models` equals the built-in catalog and the Messages origin is the official API, `https://api.deepseek.com`, the route serves the official `GET https://api.deepseek.com/models` listing instead. Listing requests carry the API key in `x-api-key` and the harness `User-Agent`, and reject redirects; without an API key the route requests nothing. The origin check ignores the Messages path and applies equally to `baseURL` and `$DEEPSEEK_BASE_URL`. Other origins serve `models` without a listing request. Discovery does not probe inference endpoints.

The first access waits for the listing up to `modelsTimeoutMs`. The next access after `modelsMaxAgeMs` (ten minutes by default) returns the cached catalog and starts one background refresh. The API-key route has no idle polling timer. A failed or empty listing retains the previous listing, including badges; before any listing loads, the route serves the built-in catalog of the current version (`deepseek-flash` and `deepseek-v4-pro`). A listing HTTP 401 fails only that load. Each load that changes the cached listing, the first failure of a failing streak with the catalog it falls back to, each listing entry hidden because its declarations are unreadable or unusable, and each dropped badge are written to stderr with the `[llm-deepseek-api-key]` tag; stdout remains available for protocol messages, and secrets are never logged. Changed listings emit `llm/models-updated`, so open selectors reload without a page refresh. Omitted or `null` badge metadata clears a previous badge; no separate clear operation is needed. Plugin disposal stops refreshes and waits for active loads.

The listing is merged with the bundled catalog. A listed model incompatible with this build fails before inference with `CLIENT_UPGRADE_REQUIRED` or `MODEL_UNSUPPORTED`. Unlisted model ids pass through.

A `models` list that differs from the built-in catalog replaces the catalog and stops listing requests; the Models page stores an edited catalog there. Removing that list, as **Restore defaults** on the Models page does, returns the route to the listing, and the next access loads the listing again even when the cached one is still fresh. A list identical to the built-in catalog counts as uncustomized.

| Field | Default | Meaning |
|---|---|---|
| `modelsTimeoutMs` | `5,000` | Deadline of one listing request and of a first-access wait |
| `modelsMaxAgeMs` | `600,000` | Minimum age before the next access refreshes the listing or retries a failed load. `0` refreshes on every access. |

The settings namespace is the Cordis entry id, or the plugin name without an entry. Product profiles use `llm-deepseek`.

<a id="understand-the-implementation"></a>
## Understand the implementation

API-key lookup goes through `ctx.deepseekAuth`, which reads the key under the route's `apiKeyEnv` reference and checks that it can travel in an HTTP header; this plugin reports an unusable key as `INVALID_CREDENTIAL`, and the shared transport reads no credential. Registrations and listeners dispose with the plugin, and disposal aborts an in-flight listing request. Shared Host wiring supplies attachments, request extensions, and atomic retry-policy updates; this plugin registers only its own route and uses the transport's `connect` and `admit` hooks for the listed catalog and the gate. The listing request, its cache, and catalog resolution come from the shared transport; the cache lives in memory and is keyed by endpoint and a SHA-256 of the key, so another key loads its own listing. A `loader/volatile-update` listener discards the cached listing whenever the route starts or stops following it.

<a id="further-exploration"></a>
## Further Exploration

[LLM streaming](../../../docs/subsystems/llm-streaming.md) · [Messages](../llm-deepseek/README.md)

<a id="model-experience"></a>
## Model Experience

### Authenticated model requests

#### What the model sees

Requests on `deepseek-official` add no model-visible text from this plugin; the shared Messages transport serializes requests.

#### Token effect

Authentication, discovery, and the listing add no input tokens. The followed listing sets each model's context window and default output cap, which each request's logged context and header record.

#### KV Cache effect

Credentials and catalog availability do not enter model input; the protocol transport owns request-prefix serialization. A listing change to a model's system prompt or tool update mode changes how later system prompt or tool updates are serialized.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

- A configured catalog is configuration metadata, not remote validation that a model is accepted; actual calls can still fail.
- The Models page shows the built-in catalog while the route follows the listing, so a model only the listing offers appears only in model selectors. Editing that catalog on the page stores the rows the page shows, which drops such a model until **Restore defaults**.
- A customized catalog does not receive models the listing adds later.
- Customization is judged against the running version's built-in catalog, so a saved `models` list equal to an earlier version's built-in catalog counts as customized once the built-in catalog changes and stops following the listing until **Restore defaults**.
- The listing cache lives in memory; a start without network serves the built-in catalog until a listing loads.
- The Web model picker loads the catalog on connection. A later change on the server reaches the picker once a model lookup refreshes the cache and the plugin emits `llm/models-updated`.
- When the current version can serve no listed model, the route offers no models.

<a id="dev-note"></a>
### Dev Note

Registration and authentication tests also cover the Loader composition in the shared transport package.
