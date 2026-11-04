/** Native read of the shared UI language preference through the Web application's RPC API. */

import { randomUUID } from 'node:crypto'

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Authenticate the native HTTP client through the Web application's launch URL.
 * @param authenticatedUrl - URL supplied by the running Desktop Host.
 * @param send - Electron session fetch, retaining the Web authentication cookie.
 * @returns A reader of the saved UI language, or null when none is saved; each read observes live settings.
 */
export async function connectDesktopLocalePreference(
  authenticatedUrl: string,
  send: (input: string, init?: RequestInit) => Promise<Response>,
): Promise<() => Promise<string | null>> {
  const origin = new URL(authenticatedUrl).origin
  const authenticated = await send(authenticatedUrl, { credentials: 'include' })
  await authenticated.body?.cancel()
  if (!authenticated.ok) throw new Error('desktop locale: Web authentication failed')
  return async () => {
    const rpcId = randomUUID()
    const method = 'settings/describe'
    const response = await send(new URL(`/api/${method}`, origin).href, {
      method: 'POST', credentials: 'include', redirect: 'error',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args: {} } }),
    })
    if (!response.ok) throw new Error('desktop locale: Web request failed')
    const envelope: unknown = await response.json()
    if (!record(envelope) || envelope.type !== 'server-response' || envelope.rpcId !== rpcId
      || !record(envelope.result) || envelope.result.ok !== true) {
      throw new Error('desktop locale: Web RPC failed')
    }
    const settings = envelope.result.value
    if (!record(settings) || !Array.isArray(settings.namespaces)) throw new Error('desktop locale: missing settings namespaces')
    const locale: unknown = settings.namespaces.find((item: unknown) => record(item) && item.ns === 'locale')
    if (!record(locale) || !record(locale.value)
      || (locale.value.preference !== undefined && typeof locale.value.preference !== 'string')) {
      throw new Error('desktop locale: invalid locale preference')
    }
    return locale.value.preference ?? null
  }
}
