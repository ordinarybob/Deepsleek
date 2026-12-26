# DeepSeek API 密钥授权

[English](account.md) | 中文

`ctx.deepseekAuth` 为调用兼容 DeepSeek API 的 Host 插件提供请求头。[API 密钥路由](../../packages/llm/llm-deepseek-api-key/README.zh.md)提供当前连接设置。Host 校验目标地址后，通过[凭据服务](credentials.zh.md)读取密钥。

## 为单次请求授权

配置 `baseURL`，或在启动环境中设置 `DEEPSEEK_BASE_URL`。默认凭据引用为 `DEEPSEEK_API_KEY`。只配置密钥时，路由没有目标地址。

插件调用 `authorize()` 时传入本次请求的目标地址。服务会比对目标与所配置 HTTP(S) 源的协议、主机和端口，并拒绝含凭据的 URL。调用方必须将请求头留在 Host 上，使用服务返回的端点并拒绝重定向。[授权服务参考](../../packages/account/deepseek-auth/README.zh.md)列出了请求示例和可用的请求头格式。

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.zh.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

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
