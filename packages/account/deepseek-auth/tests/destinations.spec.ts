/** Where a credential may be sent: absolute destinations, and the deployment of a kind no model route connected. */
import { afterEach, describe, expect, it } from 'vitest'
import { disposeMounted, mount, request, summary } from './harness.ts'

afterEach(disposeMounted)

describe('absolute destinations', () => {
  const ROUTE = 'https://route.deepseek.test/anthropic'

  it('offers a kind for a URL under the origin of its deployment', async () => {
    const ctx = await mount()
    ctx.effect(() => ctx.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL: ROUTE })))
    const url = 'https://route.deepseek.test/anthropic/v1/models'
    expect(summary(ctx.deepseekAuth.candidates(request({ billing: 'api-key', destination: { url } })))).toEqual([`api-key ${url}`])
  })

  it.each([
    'https://other.deepseek.test/anthropic/v1/models',
    'http://route.deepseek.test/anthropic/v1/models',
    'https://user:secret@route.deepseek.test/anthropic/v1/models',
    'https://:secret@route.deepseek.test/anthropic/v1/models',
  ])('offers no kind for %s, which is outside the deployment or embeds credentials', async (url) => {
    const ctx = await mount()
    ctx.effect(() => ctx.deepseekAuth.connect('api-key', 'deepseek-official', () => ({ baseURL: ROUTE })))
    expect(ctx.deepseekAuth.candidates(request({ billing: 'api-key', destination: { url } }))).toEqual([])
  })

  it('marks a kind unresolved for a destination that is no URL', async () => {
    const ctx = await mount({ environment: { DEEPSEEK_BASE_URL: ROUTE } })
    expect(ctx.deepseekAuth.candidates(request({ billing: 'api-key', destination: { url: 'not a url' } })))
      .toMatchObject([{ kind: 'api-key', unresolved: 'connection' }])
  })
})

describe('the configured deployment without a connected route', () => {
  it.each([[{}], [{ DEEPSEEK_BASE_URL: '' }]])('offers no API key for environment %j', async (environment) => {
    const ctx = await mount({ environment })
    expect(ctx.deepseekAuth.candidates(request())).toEqual([])
  })

  it('never sends a stored key to a project-selected endpoint', async () => {
    const ctx = await mount({
      stored: { DEEPSEEK_API_KEY: 'stored-key' },
      project: { DEEPSEEK_BASE_URL: 'https://project.example' },
    })
    expect(await ctx.deepseekAuth.authorize(request())).toBeUndefined()
  })

  it('uses the origin named by DEEPSEEK_BASE_URL', async () => {
    const ctx = await mount({ environment: { DEEPSEEK_BASE_URL: 'https://gateway.test/anthropic' } })
    expect(summary(ctx.deepseekAuth.candidates(request()))).toEqual(['api-key https://gateway.test/v1/messages'])
  })

  it('rechecks the origin after applying a supplied path', async () => {
    const ctx = await mount({ environment: { DEEPSEEK_BASE_URL: 'https://gateway.test/anthropic' } })
    expect(ctx.deepseekAuth.candidates(request({ destination: { path: '@other.test/transfer' } }))).toEqual([])
  })

  it.each(['not a url', 'ftp://gateway.test', 'https://user:secret@gateway.test', 'https://user@gateway.test',
    'https://:secret@gateway.test', 'https://gateway.test?query', 'https://gateway.test#fragment'])(
    'is unresolved for DEEPSEEK_BASE_URL=%s, naming the deployment', async (value) => {
      const ctx = await mount({ environment: { DEEPSEEK_BASE_URL: value } })
      const [entry] = ctx.deepseekAuth.candidates(request())
      expect(entry).toMatchObject({ kind: 'api-key', unresolved: 'deployment' })
      expect(entry).toHaveProperty('error', expect.any(Error))
    })
})
