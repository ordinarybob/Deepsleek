/**
 * API-key authentication for DeepSeek-compatible requests. The configured deployment
 * determines where a key may be released. Requests without an endpoint get no credential.
 * @module @deepseek-ai/dsh-deepseek-auth
 */
import { Context, Service } from '@deepseek-ai/cordis'
import { credentialRef, credentialRefConfigured, normalizeApiKey, resolveCredentialRef } from '@deepseek-ai/dsh-credentials'
import type { ApiKeyRejection } from '@deepseek-ai/dsh-credentials'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { launchEnvironmentOf } from '@deepseek-ai/dsh-launch-environment'
import type {
  DeepSeekAuthCandidate, DeepSeekAuthConnection, DeepSeekAuthKind, DeepSeekAuthRequest, DeepSeekAuthUnresolved,
  DeepSeekAuthorization,
} from './types.ts'

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context { deepseekAuth: DeepSeekAuth }
}

/** Credential reference when the deployment names no custom key. */
const DEEPSEEK_API_KEY = credentialRef('DEEPSEEK_API_KEY')

/** Failure codes of {@link DeepSeekAuthError}. */
export type DeepSeekAuthErrorCode =
  /** A second connection of one kind; one model route plugin owns each kind's deployment. */
  | 'DUPLICATE_CONNECTION'
  /** The configured API key is blank or cannot travel in an HTTP header. */
  | 'INVALID_CREDENTIAL'
  /** The connection of the kind an operation reached does not resolve. */
  | 'UNRESOLVED_CONNECTION'

/** A DeepSeek authentication failure; `message` never contains a credential. */
export class DeepSeekAuthError extends HarnessError {
  declare readonly code: DeepSeekAuthErrorCode

  /**
   * @param message - what failed and what to change.
   * @param code - the failure class.
   * @param options - the underlying failure.
   */
  constructor(message: string, code: DeepSeekAuthErrorCode, options?: ErrorOptions) {
    super(message, code, options)
    // Consumers quote this name in their own diagnostics, so it does not follow a bundler's class renaming.
    this.name = 'DeepSeekAuthError'
  }
}

/**
 * The diagnostic for a configured API key that cannot be sent. The key never enters the text: `reference` names where to
 * fix it. The Models page is named as the writer it usually is, not as the only one, because the same value can arrive
 * from a hand-edited `.env` or a shell export in a composition that mounts no credentials service.
 * @param reason - why the key cannot be sent.
 * @param owner - settings namespace or plugin name prefixed to the text.
 * @param reference - the credential reference the key was read under.
 * @returns the message of the `INVALID_CREDENTIAL` failure.
 */
function unusableKey(reason: ApiKeyRejection, owner: string, reference: string): string {
  const defect: Record<ApiKeyRejection, string> = {
    empty: `is blank; set ${reference} to the raw key (the web Models page writes it) or export it in the launching`
      + ' environment',
    illegalCharacters: `contains characters no HTTP header can carry; set ${reference} to the raw key alone (the web Models`
      + ' page writes it)',
  }
  return `${owner}: the API key resolved from ${reference} ${defect[reason]}`
}

/** API-key authorization restricted to the configured HTTP(S) origin. */
export class DeepSeekAuth extends Service {
  private connection: { route: string; read: () => DeepSeekAuthConnection | undefined } | undefined

  /** @param ctx - Host context providing credentials and the launch environment. */
  constructor(ctx: Context) {
    super(ctx, 'deepseekAuth')
  }

  /**
   * Connect the API-key route inside a Cordis effect. Reads its settings for each authorization.
   * @param kind - the API-key credential kind.
   * @param route - provider route the plugin registers.
   * @param connection - current deployment settings, or undefined if the route has no endpoint.
   * @returns the disposer removing this connection.
   * @throws {DeepSeekAuthError} code `DUPLICATE_CONNECTION` while a route is already connected.
   */
  connect(kind: DeepSeekAuthKind, route: string, connection: () => DeepSeekAuthConnection | undefined): () => void {
    if (this.connection !== undefined) {
      throw new DeepSeekAuthError(`deepseek-auth: the ${kind} deployment is already connected`, 'DUPLICATE_CONNECTION')
    }
    const current = { route, read: connection }
    this.connection = current
    return () => { if (this.connection === current) this.connection = undefined }
  }

  /**
   * Identify the connected API-key route.
   * @param route - provider route of a model request, when known.
   * @returns the credential kind or undefined when the route is not connected.
   */
  routeKind(route: string | undefined): DeepSeekAuthKind | undefined {
    return this.connection !== undefined && this.connection.route === route ? 'api-key' : undefined
  }

  /**
   * Bind an API key to its configured endpoint without reading any credentials.
   * @param request - the destination, accepted credentials and optional connection snapshot.
   * @returns one candidate, one unresolved connection, or an empty list for an ineligible request.
   */
  candidates(request: DeepSeekAuthRequest): (DeepSeekAuthCandidate | DeepSeekAuthUnresolved)[] {
    if (!request.accepts.includes('api-key') || request.billing === 'account') return []
    const kind = 'api-key'
    const snapshot = request.connections?.[kind]
    let connection: DeepSeekAuthConnection | undefined
    if (snapshot !== undefined) connection = snapshot
    else if (this.connection !== undefined) {
      try { connection = this.connection.read() }
      catch (error) { return [{ kind, unresolved: 'connection', error }] }
    } else {
      const baseURL = launchEnvironmentOf(this.ctx).getFrom('DEEPSEEK_BASE_URL', ['process', 'user-env'])?.value
      if (!baseURL) return []
      connection = { baseURL }
    }
    if (connection === undefined) return []
    const deployment = URL.parse(connection.baseURL)
    if (!deployment || !['http:', 'https:'].includes(deployment.protocol)
      || deployment.username || deployment.password || deployment.search || deployment.hash) {
      const unresolved = snapshot === undefined && this.connection === undefined ? 'deployment' : 'connection'
      const error = new DeepSeekAuthError(
        'baseURL must be an HTTP(S) root without credentials, query, or fragment', 'UNRESOLVED_CONNECTION',
      )
      return [{ kind, unresolved, error }]
    }
    const target = request.destination
    const endpoint = 'path' in target ? deployment.origin + target.path : target.url
    const destination = URL.parse(endpoint)
    if (!destination) {
      const error = new DeepSeekAuthError('invalid destination URL', 'UNRESOLVED_CONNECTION')
      return [{ kind, unresolved: 'connection', error }]
    }
    if (destination.protocol !== deployment.protocol || destination.origin !== deployment.origin
      || destination.username || destination.password) return []
    return [this.apiKey(connection, endpoint, request)]
  }

  /**
   * Release the API key only for an eligible destination. Store failures propagate.
   * @param request - the request to authorize.
   * @param signal - cancellation for the credential lookup.
   * @returns the request headers and endpoint, or undefined if no credential applies.
   * @throws {DeepSeekAuthError} code `UNRESOLVED_CONNECTION` for an invalid deployment or
   *   `INVALID_CREDENTIAL` for an unusable key.
   */
  async authorize(request: DeepSeekAuthRequest, signal?: AbortSignal): Promise<DeepSeekAuthorization | undefined> {
    const [candidate] = this.candidates(request)
    if (candidate === undefined) return undefined
    if ('unresolved' in candidate) {
      throw new DeepSeekAuthError(
        `deepseek-auth: the api-key ${candidate.unresolved} does not resolve: ${String(candidate.error)}`,
        'UNRESOLVED_CONNECTION', { cause: candidate.error },
      )
    }
    return await candidate.resolve(signal)
  }

  /** The API key read under the connection's reference, sent in the headers the request names. */
  private apiKey(connection: DeepSeekAuthConnection, endpoint: string, request: DeepSeekAuthRequest): DeepSeekAuthCandidate {
    const { ctx } = this
    const reference = connection.reference ?? DEEPSEEK_API_KEY
    const owner = connection.owner ?? request.consumer
    return {
      kind: 'api-key', endpoint, reference,
      configured: () => credentialRefConfigured(ctx, reference),
      resolve: async (signal) => {
        signal?.throwIfAborted()
        const raw = await resolveCredentialRef(ctx, reference)
        if (raw === undefined) return undefined
        const checked = normalizeApiKey(raw)
        if (!checked.ok) throw new DeepSeekAuthError(unusableKey(checked.reason, owner, reference), 'INVALID_CREDENTIAL')
        const headers: Record<string, string> = {}
        for (const header of request.apiKeyHeaders ?? ['authorization']) {
          headers[header] = header === 'authorization' ? `Bearer ${checked.value}` : checked.value
        }
        return { kind: 'api-key', endpoint, reference, headers }
      },
    }
  }
}

export default DeepSeekAuth
