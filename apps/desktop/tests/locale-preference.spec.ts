/** The native language read reuses authenticated Web RPC and reads only the settings directory. */
import { describe, expect, it, vi } from 'vitest'
import { clearEarlierHostCookies, connectDesktopLocalePreference } from '../src/locale-preference.ts'

function transport(preference?: string) {
  const send = vi.fn<Parameters<typeof connectDesktopLocalePreference>[1]>(async (_input, init) => {
    if (init?.method !== 'POST') return new Response('index')
    const { rpcId, method } = JSON.parse(init.body as string) as { rpcId: string; method: string }
    const value = method === 'settings/describe'
      ? { namespaces: [{ ns: 'locale', value: preference === undefined ? {} : { preference } }] }
      : undefined
    return Response.json({ type: 'server-response', rpcId, result: { ok: true, value } })
  })
  return { send }
}

const url = 'http://127.0.0.1:19387/?token=fixture'

describe('desktop language preference', () => {
  it('authenticates through Web and reads the saved language with one settings request', async () => {
    const host = transport('zh')
    const read = await connectDesktopLocalePreference(url, host.send)
    expect(host.send).toHaveBeenCalledExactlyOnceWith(url, { credentials: 'include' })
    host.send.mockClear()
    expect(await read()).toBe('zh')
    expect(host.send).toHaveBeenCalledOnce()
    const [input, init] = host.send.mock.calls[0]!
    expect(input).toBe('http://127.0.0.1:19387/api/settings/describe')
    expect(init).toMatchObject({ credentials: 'include', redirect: 'error' })
  })

  it('reads an unset preference as null', async () => {
    const read = await connectDesktopLocalePreference(url, transport().send)
    expect(await read()).toBeNull()
  })

  it('rejects unmatched RPC envelopes', async () => {
    const host = transport()
    const read = await connectDesktopLocalePreference(url, host.send)
    host.send.mockResolvedValueOnce(Response.json({ type: 'server-response', rpcId: 'other', result: { ok: true } }))
    await expect(read()).rejects.toThrow('Web RPC failed')
  })

  it('refuses an unauthenticated Web launch', async () => {
    const send = vi.fn<Parameters<typeof connectDesktopLocalePreference>[1]>(async () => new Response(null, { status: 401 }))
    await expect(connectDesktopLocalePreference(url, send)).rejects.toThrow('Web authentication failed')
  })
})

describe('earlier Host cookies', () => {
  it('removes only the Host authentication cookies sent to the Host root', async () => {
    const names = ['dsh-auth-earlier', 'dsh-auth-older', 'unrelated']
    const get = vi.fn(async () => names.map(name => ({ name })))
    const remove = vi.fn(async () => undefined)
    await clearEarlierHostCookies({ get, remove }, url)
    const root = new URL('/', url).href
    expect(get).toHaveBeenCalledExactlyOnceWith({ url: root })
    expect(remove.mock.calls).toEqual([
      [root, 'dsh-auth-earlier'],
      [root, 'dsh-auth-older'],
    ])
  })
})
