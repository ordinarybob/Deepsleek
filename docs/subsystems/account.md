# DeepSeek API-key authorization

English | [中文](account.zh.md)

`ctx.deepseekAuth` supplies request headers to Host plugins that use a DeepSeek-compatible API. The [API-key route](../../packages/llm/llm-deepseek-api-key/README.md) supplies its current connection settings. The Host reads the key through the [credential service](credentials.md) after checking the destination.

## Authorize one request

Configure `baseURL` or set `DEEPSEEK_BASE_URL` in the launch environment. The default credential reference is `DEEPSEEK_API_KEY`. A key alone leaves the route without a destination.

A plugin calls `authorize()` with the destination of one request. The service checks its scheme, host and port against the configured HTTP(S) origin and rejects URLs containing credentials. The calling plugin must keep the headers on the Host, use the returned endpoint and reject redirects. The [authorization service reference](../../packages/account/deepseek-auth/README.md) shows a request and the available header formats.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxdeepseekauth--deepseekauth"></a>

### `ctx.deepseekAuth` — `DeepSeekAuth`

API-key authorization restricted to the configured HTTP(S) origin.

```ts cordis-catalog
/**
 * Connect the API-key route inside a Cordis effect. Reads its settings for each authorization.
 * @param kind - the API-key credential kind.
 * @param route - provider route the plugin registers.
 * @param connection - current deployment settings, or undefined if the route has no endpoint.
 * @returns the disposer removing this connection.
 * @throws {DeepSeekAuthError} code `DUPLICATE_CONNECTION` while a route is already connected.
 */
connect(kind: DeepSeekAuthKind, route: string, connection: () => DeepSeekAuthConnection | undefined): () => void

/**
 * Identify the connected API-key route.
 * @param route - provider route of a model request, when known.
 * @returns the credential kind or undefined when the route is not connected.
 */
routeKind(route: string | undefined): DeepSeekAuthKind | undefined

/**
 * Bind an API key to its configured endpoint without reading any credentials.
 * @param request - the destination, accepted credentials and optional connection snapshot.
 * @returns one candidate, one unresolved connection, or an empty list for an ineligible request.
 */
candidates(request: DeepSeekAuthRequest): (DeepSeekAuthCandidate | DeepSeekAuthUnresolved)[]

/**
 * Release the API key only for an eligible destination. Store failures propagate.
 * @param request - the request to authorize.
 * @param signal - cancellation for the credential lookup.
 * @returns the request headers and endpoint, or undefined if no credential applies.
 * @throws {DeepSeekAuthError} code `UNRESOLVED_CONNECTION` for an invalid deployment or
 *   `INVALID_CREDENTIAL` for an unusable key.
 */
async authorize(request: DeepSeekAuthRequest, signal?: AbortSignal): Promise<DeepSeekAuthorization | undefined>
```

Source: [`packages/account/deepseek-auth/src/index.ts`](../../packages/account/deepseek-auth/src/index.ts)
<!-- END GENERATED cordis-surface -->
