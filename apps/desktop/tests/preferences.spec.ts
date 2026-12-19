import { afterEach, expect, it, vi } from 'vitest'
import { readDesktopPreferences } from '../src/preferences.ts'

const cookie = 'dsh-desktop-session=private'
const url = 'https://127.0.0.1:4080/'
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

function requestBody(init?: RequestInit): string {
  if (typeof init?.body !== 'string') throw new TypeError('Expected a JSON request body')
  return init.body
}

function host(namespaces: unknown[]) {
  const request = vi.fn<typeof fetch>(async (_input, init) => {
    const { rpcId } = JSON.parse(requestBody(init)) as { rpcId: string }
    return Response.json({ type: 'server-response', rpcId, result: { ok: true, value: { namespaces } } })
  })
  vi.stubGlobal('fetch', request)
  return request
}

it('reads only shell preferences through the authenticated Host without following redirects', async () => {
  const request = host([
    { ns: 'locale', value: { preference: 'ja' } },
    { ns: 'ui-theme', value: { preference: 'dark' } },
    { ns: 'llm-deepseek', value: { apiKeyEnv: 'PROVIDER_KEY' } },
  ])
  await expect(readDesktopPreferences(url, cookie)).resolves.toEqual({ localePreference: 'ja', themePreference: 'dark' })
  const body = requestBody(request.mock.calls[0]?.[1])
  expect(request).toHaveBeenCalledExactlyOnceWith(url + 'api/settings/describe', {
    method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json', cookie }, body,
  })
  const { rpcId, ...envelope } = JSON.parse(body) as Record<string, unknown>
  expect(rpcId).toEqual(expect.any(String))
  expect(envelope).toEqual({ type: 'client-request', method: 'settings/describe', payload: { args: {} } })
})

it('uses system defaults when no language or theme is selected and ignores invalid optional themes', async () => {
  const language = { ns: 'locale', value: {} }
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  host([language])
  await expect(readDesktopPreferences(url, cookie)).resolves.toEqual({ localePreference: null, themePreference: 'system' })
  expect(warn).not.toHaveBeenCalled()
  host([language, { ns: 'ui-theme', value: { preference: 42 } }])
  await expect(readDesktopPreferences(url, cookie)).resolves.toEqual({ localePreference: null, themePreference: 'system' })
  expect(warn).toHaveBeenCalledOnce()
})

it('rejects malformed settings and mismatched or unauthorized responses without disclosing credentials', async () => {
  const request = host([{ ns: 'locale', value: { preference: false } }])
  await expect(readDesktopPreferences(url, cookie)).rejects.toMatchObject({
    name: 'DesktopPreferencesError', code: 'DESKTOP_PREFERENCES_INVALID_RESPONSE', message: 'desktop preferences: invalid language setting',
  })
  request.mockResolvedValueOnce(Response.json({ type: 'server-response', rpcId: 'other', result: { ok: true } }))
  await expect(readDesktopPreferences(url, cookie)).rejects.toThrow('Host RPC failed')
  request.mockResolvedValueOnce(new Response(cookie, { status: 401 }))
  await expect(readDesktopPreferences(url, cookie)).rejects.toMatchObject({
    code: 'DESKTOP_PREFERENCES_UNAVAILABLE', message: 'desktop preferences: Host request failed',
  })
  request.mockResolvedValueOnce(new Response(cookie))
  await expect(readDesktopPreferences(url, cookie)).rejects.toMatchObject({
    code: 'DESKTOP_PREFERENCES_INVALID_RESPONSE', message: 'desktop preferences: invalid Host response',
  })
  const cause = new TypeError('connection closed')
  request.mockRejectedValueOnce(cause)
  await expect(readDesktopPreferences(url, cookie)).rejects.toMatchObject({ code: 'DESKTOP_PREFERENCES_UNAVAILABLE', cause })
})
