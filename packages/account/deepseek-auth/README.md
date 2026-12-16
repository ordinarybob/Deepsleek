---
description: "API-key authorization for plugins that call a configured DeepSeek-compatible endpoint."
kind: "package-reference"
---

# @deepseek-ai/dsh-deepseek-auth

English | [中文](README.zh.md)

## Summary

`ctx.deepseekAuth` resolves an API key for a Host plugin only after checking the destination against a configured HTTP(S) origin. The service performs no network requests and stores no keys.

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Further Exploration](#further-exploration)
- [Model Experience](#model-experience)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)
- [Dev Note](#dev-note)

-----

<a id="use-this-package"></a>
## Use this package

A plugin that calls a DeepSeek API asks this service for the credential of one request. The plugin sends the request itself and words its own failures.

### Authorizing a request

Mount this service alongside [the API-key route](../../llm/llm-deepseek-api-key/README.md). The route connects its current `baseURL` and key reference. Without a route a plugin must supply a connection or set `DEEPSEEK_BASE_URL` in the launch environment. The default key reference is `DEEPSEEK_API_KEY`. A key alone never selects a destination.

```ts
import type { DeepSeekAuth } from '@deepseek-ai/dsh-deepseek-auth'

export async function sendMessage(service: DeepSeekAuth, body: string) {
  const auth = await service.authorize({
    consumer: 'example',
    accepts: ['api-key'],
    destination: { path: '/v1/messages' },
    apiKeyHeaders: ['x-api-key'],
  })
  if (!auth) return
  return fetch(auth.endpoint, { method: 'POST', headers: auth.headers, body, redirect: 'error' })
}
```

A path is relative to the deployment origin. A plugin using a path-prefixed gateway should pass its full URL as `destination.url`. The service checks the scheme, host and port and excludes embedded credentials. Use the returned endpoint unchanged, reject redirects, and keep headers on the Host. Omitting `apiKeyHeaders` selects Bearer authorization.

### What can go wrong

- No eligible endpoint or no key yields `undefined`. A request restricted to another credential kind cannot use an API key.
- `UNRESOLVED_CONNECTION` indicates invalid deployment settings. `INVALID_CREDENTIAL` indicates a key that cannot be used as a header. Credential store errors propagate.
- A second route connection throws `DUPLICATE_CONNECTION`.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

This section explains the design decisions behind the service; the observable behavior is covered in [Use this package](#use-this-package).

### Design philosophy

`candidates()` checks the destination before credential lookup. A per-request `connections` snapshot takes precedence over the connected route, which takes precedence over the launch environment. The route can capture its own settings for a request so a live edit never pairs a new key with an old endpoint.

### Source map

| File | Role |
|---|---|
| [`src/index.ts`](src/index.ts) | Connection lifecycle, destination checks, credential lookup, `DeepSeekAuthError` |
| [`src/types.ts`](src/types.ts) | Request, connection, candidate, and authorization types |

### Lifecycle

The disposer from `connect()` removes the route connection. Each `resolve()` reads the current credential.

</details>

-----

<a id="further-exploration"></a>
## Further Exploration

- [DeepSeek API-key route](../../llm/llm-deepseek-api-key/README.md) — settings and model discovery.
- [Credential-reference seam](../../credentials/credentials/README.md) — how a key reference is read and checked.

-----

<a id="model-experience"></a>
## Model Experience

None, as the service releases request headers to Host plugins and contributes nothing to a model request's content. Its consumers word the failures a model reads.

#### KV Cache effect

No invalidation; no credential enters a request prefix.

## Known Limitations and Deferred Work

<a id="known-limitations-and-deferred-work"></a>

These limits define when this package is a poor fit or needs special care. They are current package constraints, not a task backlog.

- **One connected route** — a plugin with its own key and endpoint passes its own connection in the request.
- **No credential validation** — `configured()` reports presence only, so a wrong key counts as configured until the destination rejects it.

<a id="dev-note"></a>
### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

None.

</details>
