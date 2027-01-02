/** Route lifetime and per-request configuration precedence. */
import { afterEach, describe, expect, it } from 'vitest'
import { DeepSeekAuthError } from '@deepseek-ai/dsh-deepseek-auth'
import { disposeMounted, mount, request, summary } from './harness.ts'

const ROUTE = 'https://route.test/anthropic'
const AUTHORIZED = ['api-key https://route.test/v1/messages']

afterEach(disposeMounted)

describe('connections', () => {
  it('requires an explicit endpoint even with a configured key', async () => {
    const ctx = await mount({ environment: { DEEPSEEK_API_KEY: 'key' } })
    expect(ctx.deepseekAuth.candidates(request())).toEqual([])
    expect(ctx.deepseekAuth.candidates(request({ destination: { url: 'https://api.deepseek.com/v1/messages' } }))).toEqual([])
  })

  it('honors accepted credential kinds and billing without substituting the key for an account', async () => {
    const ctx = await mount({ environment: { DEEPSEEK_BASE_URL: ROUTE } })
    expect(summary(ctx.deepseekAuth.candidates(request({ billing: 'auto' })))).toEqual(AUTHORIZED)
    expect(ctx.deepseekAuth.candidates(request({ accepts: ['account'] }))).toEqual([])
    expect(ctx.deepseekAuth.candidates(request({ accepts: ['api-key', 'account'], billing: 'account' }))).toEqual([])
  })

  it('ignores ambient settings when the connected route has no endpoint', async () => {
    const ctx = await mount({ environment: { DEEPSEEK_BASE_URL: ROUTE } })
    ctx.effect(() => ctx.deepseekAuth.connect('api-key', 'deepseek-official', () => undefined))
    expect(ctx.deepseekAuth.candidates(request())).toEqual([])
  })

  it('reads the connected settings for each request', async () => {
    const ctx = await mount()
    let baseURL = ROUTE
    ctx.effect(() => ctx.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL })))
    baseURL = 'https://next.deepseek.test/anthropic'
    expect(summary(ctx.deepseekAuth.candidates(request({ billing: 'api-key' })))).toEqual(['api-key https://next.deepseek.test/v1/messages'])
  })

  it('removes a connection with the plugin that made it', async () => {
    const ctx = await mount()
    const plugin = ctx.use({ name: 'route', inject: ['deepseekAuth'], apply: (scope: typeof ctx) => {
      scope.effect(() => scope.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL: ROUTE })))
    } })
    await plugin
    expect(summary(ctx.deepseekAuth.candidates(request()))).toEqual(AUTHORIZED)
    expect(ctx.deepseekAuth.routeKind('deepseek-official')).toBe('api-key')
    expect(ctx.deepseekAuth.routeKind('custom')).toBeUndefined()
    await plugin.dispose()
    expect(ctx.deepseekAuth.routeKind('deepseek-official')).toBeUndefined()
    expect(ctx.deepseekAuth.routeKind(undefined)).toBeUndefined()
    expect(ctx.deepseekAuth.candidates(request())).toEqual([])
  })

  it('refuses a second connection and ignores a late second disposal', async () => {
    const ctx = await mount()
    const dispose = ctx.deepseekAuth.connect('api-key', 'first', () => ({ baseURL: ROUTE }))
    expect(() => ctx.deepseekAuth.connect('api-key', 'other', () => ({ baseURL: ROUTE })))
      .toThrow(expect.objectContaining({ constructor: DeepSeekAuthError, code: 'DUPLICATE_CONNECTION' }))
    dispose()
    const close = ctx.deepseekAuth.connect('api-key', 'second', () => ({ baseURL: ROUTE }))
    dispose()
    expect(ctx.deepseekAuth.routeKind('second')).toBe('api-key')
    close()
  })

  it('prefers the connection a request carries over the connected one', async () => {
    const ctx = await mount()
    ctx.effect(() => ctx.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL: ROUTE })))
    const own = { 'api-key': { baseURL: 'https://own.deepseek.test/api/v1/tools' } }
    expect(summary(ctx.deepseekAuth.candidates(request({ billing: 'api-key', connections: own })))).toEqual(['api-key https://own.deepseek.test/v1/messages'])
  })

  it('marks the connected deployment unresolved for an invalid base URL', async () => {
    const ctx = await mount()
    ctx.effect(() => ctx.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL: 'not a url' })))
    expect(ctx.deepseekAuth.candidates(request())).toMatchObject([{ kind: 'api-key', unresolved: 'connection' }])
  })
})
