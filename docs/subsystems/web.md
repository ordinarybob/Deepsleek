# Web Access

English | [中文](web.zh.md)

[Web access](../../packages/web/web) is an optional [capability seam](../glossary.md#capability-seam). `ctx.web` keeps separate registries for search and fetch, with image search as an optional operation of a search provider. The base bundle configures [HTTP fetch](../../packages/web/web-fetch-http) and leaves search unconfigured. Plugins such as [Exa](../../packages/web/web-search-exa) and [Perplexity](../../packages/web/web-search-perplexity) can supply search. The [tool plugin](../../packages/web/tool-web) owns the `web_search` and `web_fetch` schemas independently of the selected providers.

Source: [`packages/web/web/src/types.ts`](../../packages/web/web/src/types.ts)

## Why one capability has two operations

Search and fetch share no request schema and no business logic, but they are deliberately one `ctx.web` middle layer: one provider-selection policy owner, one abort/error vocabulary, and one product-facing "how this harness reaches the web" configuration API. The cost is the parallel `searchX`/`fetchX` method pairs on the service; that parallelism is intentional, not a missed extraction. Providers register **capabilities** (a `WebSearchProvider` or `WebFetchProvider`), not tools; the model-facing names, schemas, prompt guidance, and presentation all live in the single `dsh-tool-web` consumer.

## Search request and result

Each seam request carries exactly one `query`. The `dsh-tool-web` consumer accepts a `queries` array and fans it out into separate seam requests; a one-item array performs one search. `maxResults` is a consumer-owned bound (`dsh-tool-web`'s `searchMaxResults` config, default `10`) passed through the seam and enforced on the way back — if a provider over-returns, the seam truncates `sources[]` and sets `truncated`.

```ts type-equiv
/**
 * What one search-capable backend is asked to search. Each request carries one
 * query; a consumer may issue several requests. `maxResults` is a
 * `dsh-tool-web`-layer bound passed through unchanged and enforced on the way
 * back by the seam (see {@link WebSearchResult}).
 */
interface WebSearchRequest {
  readonly query: string
  /**
   * Upper bound on returned sources; the seam truncates to it. Omitted = no
   * bound. `dsh-tool-web` always sets it. A provider whose API supports a
   * result-count control should apply it
   * at the request layer as a cost/latency optimization; the seam enforces the
   * bound regardless.
   */
  readonly maxResults?: number
  /**
   * Provider route id of the model request this search serves. The selected
   * search provider may use it for authentication. Omitted = no model request.
   */
  readonly llmProvider?: string
}
```

```ts type-equiv
/**
 * Normalized search outcome. `content` is optional provider-generated answer
 * text or summary, when the provider generates one.
 * `sources[]` is the portable citation shape. `truncated` is set by the seam
 * when it cut `sources[]` down to `maxResults`.
 */
interface WebSearchResult {
  /** Optional provider-generated answer text, search context, or summary. */
  readonly content?: string
  /** Citeable sources, already truncated to the request's `maxResults`. */
  readonly sources: readonly WebSearchSource[]
  /** True when the seam dropped sources to honor `maxResults`. */
  readonly truncated: boolean
}
```

```ts type-equiv
/**
 * One citeable source. A source always has a URL; `title`, `snippet`, `summary`,
 * and `publishedAt` are optional because not every provider returns them — forcing
 * adapters to invent them would make the seam lie (some providers return
 * URL-only citations). `dsh-tool-web` renders `title ?? hostname(url)` for display.
 */
interface WebSearchSource {
  readonly url: string
  readonly title?: string
  /** Short excerpt suited to display. */
  readonly snippet?: string
  /** Longer excerpt suited to model reading; consumers bound its length. */
  readonly summary?: string
  /** Publication/crawl timestamp as a provider-supplied ISO-8601 string. */
  readonly publishedAt?: string
  /** The matched image on the page at `url`; present on every source of an image search. */
  readonly image?: WebSearchSourceImage
}
```

## Image search request and result

A search provider serves image search by implementing the optional `searchImages`. `ctx.web.searchImages()` runs it on the provider `search()` would select and fails with `WEB_IMAGE_SEARCH_UNSUPPORTED` when that provider has none; it tries no other provider. A request names a text `query`, a query `image`, or both, where the query narrows the image match. The query image is an address the provider downloads or the image bytes, with an optional `region` in fractions of the image measured from its top-left corner. Every source of the result carries the `image` it matched beside the page fields of a search source, and the seam truncates to `maxResults` as it does for `search()`. `dsh-tool-web` sends these requests for a `web_search` call that sets `type: "image"` or `image`.

```ts type-equiv
/**
 * What one image-search-capable backend is asked to find: images matching
 * `query`, images matching `image`, or images matching `image` narrowed by
 * `query`. At least one of the two is present. `maxResults` bounds the sources
 * as in {@link WebSearchRequest}.
 */
type WebImageSearchRequest = { readonly maxResults?: number } & (
  | { readonly query: string; readonly image?: WebSearchQueryImage }
  | { readonly query?: string; readonly image: WebSearchQueryImage }
)
```

```ts type-equiv
/**
 * The image an image search matches against: an address the provider downloads,
 * or the bytes of a PNG, JPEG, GIF, or WebP image. `region` restricts the match
 * to that part of the image; omitted = the whole image.
 */
type WebSearchQueryImage = (
  | { readonly kind: 'url'; readonly url: string }
  | { readonly kind: 'bytes'; readonly data: Uint8Array }
) & { readonly region?: WebSearchImageRegion }
```

```ts type-equiv
/**
 * Part of a query image as fractions of its width and height, from 0 at the
 * left and top edges to 1 at the right and bottom edges. `xMin < xMax` and
 * `yMin < yMax`.
 */
interface WebSearchImageRegion {
  readonly xMin: number
  readonly yMin: number
  readonly xMax: number
  readonly yMax: number
}
```

```ts type-equiv
/** Normalized image-search outcome: every source carries the image it matched. */
interface WebImageSearchResult {
  /** Matched images with their source pages, already truncated to the request's `maxResults`. */
  readonly sources: readonly (WebSearchSource & { readonly image: WebSearchSourceImage })[]
  /** True when the seam dropped sources to honor `maxResults`. */
  readonly truncated: boolean
}
```

```ts type-equiv
/** The image one image-search source matched. */
interface WebSearchSourceImage {
  /**
   * Address the image loads from: a provider-hosted copy when the provider has
   * one, which can expire, otherwise the address on the origin site.
   */
  readonly url: string
  /** Provider-hosted reduced copy; can expire. */
  readonly thumbnailUrl?: string
  /** Address on the origin site when it differs from `url`; it can be unreachable. */
  readonly originUrl?: string
  /** Alternative text of the image on its page. */
  readonly alt?: string
}
```

## Fetch request and result

```ts type-equiv
/**
 * What one fetch-capable backend is asked to retrieve. The request deliberately
 * omits timeout, format, prompt, and extraction controls: cancellation is a
 * direct execution argument, while presentation and higher-level LLM concerns
 * belong outside safe retrieval.
 */
interface WebFetchRequest {
  readonly url: string
}
```

HTTP status is part of the fetched resource state, not automatically a failure: a successful network fetch of a `404`/`500` returns a `WebFetchResult` with the status code and a bounded decoded body. `url` is the final URL after allowed redirects. `WebError` is reserved for failures to safely retrieve or represent the resource.

```ts type-equiv
/**
 * Normalized fetch outcome. A successful network fetch of a non-2xx response is
 * a result, not an error: the status code is part of the fetched resource
 * state. {@link WebError} is reserved for failures to safely retrieve or
 * represent the resource.
 */
interface WebFetchResult {
  /** The final URL after allowed redirects (the request URL is in the request). */
  readonly url: string
  /** HTTP status code of the fetched response. */
  readonly statusCode: number
  /** Decoded body, classified by content kind. */
  readonly body: WebFetchBody
  /** True when the provider capped the decoded body. */
  readonly truncated: boolean
}
```

```ts type-equiv
/**
 * The decoded body of a fetched resource. A CLOSED discriminated union owned by
 * `dsh-web`: the provider decodes the kind and `dsh-tool-web` renders it, so a
 * new kind is a coordinated change across known packages, not a plugin
 * extension. Consumers `switch` on `kind` ending in `default: assertNever(...)`
 * so adding a kind breaks compilation at every consumer until handled. Each arm
 * stays its own object literal even where fields coincide, so an arm can gain
 * fields the others lack.
 */
type WebFetchBody =
  | { readonly kind: 'html'; readonly content: string }
  | { readonly kind: 'text'; readonly content: string }
```

## Provider availability

`available()` checks local configuration without making network calls. `listProviders()` includes every registered provider in registration order with its id, optional title and optional localized description. `providers()` reports each id and its local availability, sorted by id for each operation. Neither method returns credentials. The payload-free `web/providers-changed` event fires after a registration or disposal.

A provider can implement `ready(llmProvider)` to check whether it has credentials for a model route without contacting a server. `searchReady()` and `fetchReady()` ask only the selected provider. If it reports `false`, the tool plugin withholds that tool for the route. The plugin checks again when routes, credentials or provider registrations change. A missing `ready()` method counts as ready. If selection itself fails, the operation reports the corresponding `WebError` when called.

For each call, `searchProvider` or `fetchProvider` takes precedence over `DSH_WEB_SEARCH_PROVIDER` or `DSH_WEB_FETCH_PROVIDER`. When no id is set, the service selects the only available provider for that operation. With none it reports `WEB_PROVIDER_UNAVAILABLE`, and with several it reports `WEB_PROVIDER_AMBIGUOUS`. A configured id must be registered and available. Changing the chat model does not change this selection.

## Fetch network policy

The shipped Cordis, Code, and Standard presets expose `web_fetch` in every sandbox and approval mode without per-call confirmation. File sandbox presets do not govern Web network access. A deployment that needs confirmation must add a `tools/pre-execute` policy or disable fetch.

The HTTP provider does not restrict destination addresses: `web_fetch` reaches loopback, private-network, and cloud metadata hosts like any other host, and a model can send data to any URL it can reach. A cross-origin redirect requires a new tool call. A deployment that must keep the model away from private destinations needs network confinement, a `tools/pre-execute` policy, or no fetch tool.

## Errors

`WebError extends HarnessError` ([core.md](core.md) error taxonomy) with a `code: string` (open, like every other seam's error — `LlmError`, `SubagentError`), not a closed union: a provider may raise its own codes without editing `dsh-web`, and consumers must tolerate an unknown code. The codes split by owner. Seam-neutral codes are raised by the shared `WebRuntime` contract: `WEB_PROVIDER_UNAVAILABLE`, `WEB_PROVIDER_CONFIGURED_MISSING`, `WEB_PROVIDER_CONFIGURED_UNAVAILABLE`, `WEB_PROVIDER_AMBIGUOUS`, `WEB_DUPLICATE_PROVIDER` (a registration-time programming error, the analogue of `LlmRuntime`'s `DUPLICATE_ADAPTER`), `WEB_ABORTED`, `WEB_IMAGE_SEARCH_UNSUPPORTED` (the selected search provider has no image search; a provider that refuses image search raises it as well), and `WEB_PROVIDER_ERROR` (the catch-all for a provider's own failure surfaced through the seam). `dsh-web` also names `WEB_SEARCH_IMAGE_UNREACHABLE`, which an image-search provider raises when its service could not download the query image from its URL. Fetch-transport codes are owned by the `dsh-web-fetch-http` implementation and a different fetch backend need not raise them: `WEB_INVALID_URL`, `WEB_BLOCKED_URL`, `WEB_REDIRECT_BLOCKED`, `WEB_FETCH_TOO_LARGE`, `WEB_FETCH_TIMEOUT`, `WEB_UNSUPPORTED_CONTENT_TYPE`, and the network failure classes `WEB_FETCH_DNS_FAILED`, `WEB_FETCH_CONNECTION_REFUSED`, `WEB_FETCH_CONNECTION_TIMEOUT`, `WEB_FETCH_CERTIFICATE_INVALID`, `WEB_FETCH_CONNECTION_INTERRUPTED`, `WEB_FETCH_NETWORK_UNREACHABLE`, and `WEB_FETCH_NETWORK_ERROR`. The Web `web_fetch` row shows a localized summary for a network failure class and keeps the recorded message in its output.

## The service

`WebRuntime` registers search and fetch providers, rejects duplicate ids with `WEB_DUPLICATE_PROVIDER`, and resolves providers at execution time with structured selection errors. The local fetch backend accepts only HTTP(S), rejects credentials, sends each request through the installed proxy policy, repeats URL validation for every same-origin redirect hop, caps redirects, bytes, characters, and time, and decodes the body; the tool owns presentation.

<!-- BEGIN GENERATED cordis-surface (gen-cordis-catalog.ts) — do not edit between markers -->

<a id="cordis-surface"></a>

## Cordis API

Generated from source by `scripts/gen-cordis-catalog.ts` (verified fresh by `pnpm run verify-cordis-catalog` in doc-sync; regenerate with `pnpm run gen-cordis-catalog`) — the language sides differ only in locale-specific paired document paths. Signature blocks use a `ts cordis-catalog` fence and keep the original source JSDoc; dispatch modes are defined in the [primer](../cordis-primer.md#dispatch-modes), and the framework-inherited `ctx` API lives in [cordis-api/inherited.md](../cordis-api/inherited.md).

<a id="ctxweb--webruntime"></a>

### `ctx.web` — `WebRuntime`

The web access service. Registered as `ctx.web` (one instance per context) and exposed to Clients as the `web` Remote namespace (`listProviders` and `providers`).

Selection semantics (resolved at execution time, never order-dependent):

- A configured id that is registered and `available()` → that provider.
- A configured id not registered → `WEB_PROVIDER_CONFIGURED_MISSING`.
- A configured id registered but unavailable → `WEB_PROVIDER_CONFIGURED_UNAVAILABLE`.
- No id configured, exactly one registered usable provider → that provider.
- No id configured, multiple usable providers → `WEB_PROVIDER_AMBIGUOUS`.
- No id configured, no usable provider → `WEB_PROVIDER_UNAVAILABLE`.

```ts cordis-catalog
/**
 * Register a search provider. `listProviders()` lists it until the
 * registration is disposed, which happens with the calling fiber or through
 * the returned disposer; registration and disposal each emit
 * `web/providers-changed`. Throws {@link WebError} `WEB_DUPLICATE_PROVIDER`
 * if its id is already registered for search.
 * @param provider - the provider; its `id` is the registry key.
 * @returns the disposer that unregisters the provider.
 */
registerSearchProvider(provider: WebSearchProvider): () => void

/**
 * Register a fetch provider, with the listing, disposal, and event behavior
 * of {@link WebRuntime.registerSearchProvider}. Throws {@link WebError}
 * `WEB_DUPLICATE_PROVIDER` if its id is already registered for fetch.
 * @param provider - the provider; its `id` is the registry key.
 * @returns the disposer that unregisters the provider.
 */
registerFetchProvider(provider: WebFetchProvider): () => void

/**
 * List every registered search and fetch provider for provider pickers.
 * Availability does not filter the lists.
 * @returns detached `{ id, title, description }` entries per capability, in registration order.
 */
@Remote listProviders(): WebProviderList

/**
 * List provider ids and local availability for clients that use Deepsleek's provider status view.
 * @returns one list per capability, sorted by id. No credentials or settings are included.
 */
@Remote providers(): WebProviderAvailabilityList

/**
 * Run one search through the selected provider. Resolves the provider at call
 * time with the selection rules above; throws {@link WebError} when the
 * capability cannot run. The seam enforces `request.maxResults` on the result:
 * if the provider over-returns, `sources[]` is truncated and `truncated` set.
 * @param request - the query and the optional result limit.
 * @param signal - optional cancellation signal forwarded to the provider.
 * @returns the provider's results, capped to `request.maxResults`.
 */
async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult>

/**
 * Run one image search through the provider `search()` would select. Throws
 * {@link WebError} when the capability cannot run, and `WEB_IMAGE_SEARCH_UNSUPPORTED`
 * when the selected provider has no image search; no other provider is tried.
 * The seam enforces `request.maxResults` as `search()` does.
 * @param request - the query text, the query image, or both, and the optional result limit.
 * @param signal - optional cancellation signal forwarded to the provider.
 * @returns the matched images with their source pages, capped to `request.maxResults`.
 */
async searchImages(request: WebImageSearchRequest, signal?: AbortSignal): Promise<WebImageSearchResult>

/**
 * Whether the provider `search()` would select can authenticate a search made for a
 * model request on the `llmProvider` chat route. Asks only that provider's `ready()`;
 * one without `ready()` counts as ready. Makes no network calls. A selection failure
 * answers true, because `search()` reports that failure as a structured `WebError`.
 * @param llmProvider - the provider route id of the model request, when known.
 * @returns false only when the selected provider reports that it cannot authenticate.
 */
async searchReady(llmProvider?: string): Promise<boolean>

/**
 * Retrieve one URL through the selected provider. Resolves the provider at
 * call time with the selection rules above; throws {@link WebError} when the
 * capability cannot run. A non-2xx response is a result, not a throw.
 * @param request - the URL plus retrieval options.
 * @param signal - optional cancellation signal forwarded to the provider.
 * @returns the retrieval outcome; non-2xx responses resolve descriptively.
 */
async fetch(request: WebFetchRequest, signal?: AbortSignal): Promise<WebFetchResult>

/**
 * Whether the provider `fetch()` would select can authenticate a fetch made for a
 * model request on the `llmProvider` chat route. Asks only that provider's `ready()`;
 * one without `ready()` counts as ready. Makes no network calls. A selection failure
 * answers true, because `fetch()` reports that failure as a structured `WebError`.
 * @param llmProvider - the provider route id of the model request, when known.
 * @returns false only when the selected provider reports that it cannot authenticate.
 */
async fetchReady(llmProvider?: string): Promise<boolean>
```

Source: [`packages/web/web/src/index.ts`](../../packages/web/web/src/index.ts)

<a id="web-events"></a>

### `web/*` events

<a id="webproviders-changed--emit"></a>

#### `web/providers-changed` — emit

The set of registered search or fetch providers changed: one provider registered, or its registration was disposed. Payload-free; consumers re-read `ctx.web.listProviders()` (Remote `web/listProviders`) for the new list. Fires after each committed registry mutation. Observer failures are contained and cannot veto the mutation.

```ts cordis-catalog
/**
 * The set of registered search or fetch providers changed: one provider
 * registered, or its registration was disposed. Payload-free; consumers
 * re-read `ctx.web.listProviders()` (Remote `web/listProviders`) for the
 * new list. Fires after each committed registry mutation. Observer failures
 * are contained and cannot veto the mutation.
 * @mode emit
 */
'web/providers-changed'(): void
```

Source: [`packages/web/web/src/types.ts`](../../packages/web/web/src/types.ts)
<!-- END GENERATED cordis-surface -->
