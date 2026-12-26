/** Shared appearance and language preferences for the native shell and the Web document. */
import { randomUUID } from 'node:crypto'
import { HarnessError } from '@deepseek-ai/dsh-error'

type PreferenceFailure = 'DESKTOP_PREFERENCES_UNAVAILABLE' | 'DESKTOP_PREFERENCES_INVALID_RESPONSE'

/** The shell cannot load its settings from this Host. */
export class DesktopPreferencesError extends HarnessError {
  constructor(code: PreferenceFailure, detail: string, options?: ErrorOptions) {
    super(`desktop preferences: ${detail}`, code, options)
    this.name = 'DesktopPreferencesError'
  }
}

/** Settings needed before showing the main window. */
export interface DesktopPreferences {
  readonly localePreference: string | null
  readonly themePreference: 'light' | 'dark' | 'system'
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Read the current settings from the owned Desktop Host. The cookie stays in Main and is never sent on a redirect.
 * @param hostUrl - Loopback URL validated by DesktopHostProcess.
 * @param cookie - Authentication header issued for this Host instance.
 * @returns The shared locale preference and the theme, using system appearance when no usable theme is present.
 */
export async function readDesktopPreferences(hostUrl: string, cookie: string): Promise<DesktopPreferences> {
  const rpcId = randomUUID()
  const method = 'settings/describe'
  const response = await fetch(new URL(`/api/${method}`, hostUrl).href, {
    method: 'POST', redirect: 'error',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ type: 'client-request', rpcId, method, payload: { args: {} } }),
  }).catch((cause: unknown) => {
    throw new DesktopPreferencesError('DESKTOP_PREFERENCES_UNAVAILABLE', 'Host request failed', { cause })
  })
  if (!response.ok) throw new DesktopPreferencesError('DESKTOP_PREFERENCES_UNAVAILABLE', 'Host request failed')
  const envelope: unknown = await response.json().catch(() => {
    // JSON parser errors may include pieces of the settings body.
    throw new DesktopPreferencesError('DESKTOP_PREFERENCES_INVALID_RESPONSE', 'invalid Host response')
  })
  if (!record(envelope) || envelope.type !== 'server-response' || envelope.rpcId !== rpcId
    || !record(envelope.result) || envelope.result.ok !== true) {
    throw new DesktopPreferencesError('DESKTOP_PREFERENCES_INVALID_RESPONSE', 'Host RPC failed')
  }
  const settings = envelope.result.value
  if (!record(settings) || !Array.isArray(settings.namespaces)) {
    throw new DesktopPreferencesError('DESKTOP_PREFERENCES_INVALID_RESPONSE', 'missing settings namespaces')
  }
  const namespaces: unknown[] = settings.namespaces
  const locale = namespaces.find(item => record(item) && item.ns === 'locale')
  if (!record(locale) || !record(locale.value)
    || (locale.value.preference !== undefined && typeof locale.value.preference !== 'string')) {
    throw new DesktopPreferencesError('DESKTOP_PREFERENCES_INVALID_RESPONSE', 'invalid language setting')
  }
  const theme = namespaces.find(item => record(item) && item.ns === 'ui-theme')
  const preference = record(theme) && record(theme.value) ? theme.value.preference : undefined
  const localePreference = locale.value.preference ?? null
  if (preference === 'light' || preference === 'dark' || preference === 'system') {
    return { localePreference, themePreference: preference }
  }
  if (theme !== undefined) console.warn('desktop preferences: invalid Host theme preference, using system appearance')
  return { localePreference, themePreference: 'system' }
}
