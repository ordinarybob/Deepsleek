import { afterEach, describe, expect, it, vi } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { StreamChunk } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'

const streamSimple = vi.hoisted(() => vi.fn())

// A hand-declared route is built by `createProvider` over the protocol table in
// `src/provider.ts`, so the table's lazy api module is the SDK boundary this
// test can observe. A catalog route dispatches through pi-ai's own provider and
// would not see this mock.
vi.mock('@earendil-works/pi-ai/api/openai-completions.lazy', () => ({
  openAICompletionsApi: () => ({ stream: streamSimple, streamSimple }),
}))

import { PiAiAdapter } from '../src/adapter.ts'
import * as Catalog from '../src/catalog.ts'
import { resolveProfiles } from '../src/config.ts'
import { memoryAuth } from './auth-double.ts'

afterEach(() => { streamSimple.mockReset() })

/** A hand-declared OpenAI-compatible route with one fully described model. */
function gatewayAdapter(): PiAiAdapter {
  return new PiAiAdapter({
    profiles: () => resolveProfiles({
      'local-gateway': {
        api: 'openai-completions',
        baseURL: 'http://127.0.0.1:9/v1',
        models: [{ id: 'local-model', contextWindow: 8192, maxTokens: 1024 }],
      },
    }),
    resolveApiKey: () => Promise.resolve('test-key'),
    auth: memoryAuth(),
  })
}

async function drain(adapter: PiAiAdapter, provider = 'local-gateway', model = 'local-model'): Promise<StreamChunk[]> {
  const chunks: StreamChunk[] = []
  for await (const chunk of adapter.stream({
    provider, model, sessionId: brandString<SessionId>('one-session'),
    messages: [],
  })) chunks.push(chunk)
  return chunks
}

describe('pi-ai SDK request options', () => {
  it.each([
    [undefined, 'sse', 'short'],
    ['auto', 'sse', 'short'],
    ['sse', 'sse', 'short'],
    ['websocket', 'websocket', 'none'],
    ['websocket-cached', 'websocket-cached', 'none'],
  ] as const)('isolates Codex connections across endpoint changes with transport=%s', async (transport, customTransport, retention) => {
    const route = 'openai-codex'
    const catalog = Catalog.catalogProvider(route)!.baseUrl!
    let profiles = resolveProfiles({})
    const adapter = new PiAiAdapter({
      profiles: () => profiles,
      resolveApiKey: () => Promise.resolve('test-key'),
      auth: memoryAuth(),
    })
    const dispatch = async (baseURL?: string) => {
      profiles = resolveProfiles({ [route]: {
        apiKeyEnv: 'CODEX_TEST_KEY', cacheRetention: 'short',
        ...transport === undefined ? {} : { transport },
        ...baseURL === undefined ? {} : { baseURL },
      } })
      const provider = profiles.get(route)!.piProvider!
      const model = provider.getModels().find(entry => entry.api === 'openai-codex-responses')!
      const send = vi.spyOn(provider, 'streamSimple').mockImplementation(() => { throw new Error('mock SDK boundary') })
      await drain(adapter, route, model.id)
      expect(send).toHaveBeenCalledOnce()
      expect(send.mock.calls[0]?.[0].baseUrl).toBe(baseURL ?? catalog)
      const options = send.mock.calls[0]?.[2]
      expect(options?.sessionId).toBe('one-session')
      return { transport: options?.transport, retention: options?.cacheRetention }
    }
    const ordinary = { transport, retention: 'short' }
    const custom = { transport: customTransport, retention }
    expect(await dispatch()).toEqual(ordinary)
    expect(await dispatch('https://gateway.invalid/first')).toEqual(custom)
    expect(await dispatch('https://gateway.invalid/second')).toEqual(custom)
    expect(await dispatch(`${catalog}/`)).toEqual(ordinary)
    expect(await dispatch()).toEqual(ordinary)
  })

  it('does not reuse Codex sockets when the catalog only specifies per-model URLs', async () => {
    const route = 'openai-codex'
    const { baseUrl: _baseUrl, ...perModel } = Catalog.catalogProvider(route)!
    const lookup = vi.spyOn(Catalog, 'catalogProvider').mockReturnValue(perModel)
    try {
      const baseURL = 'https://gateway.invalid/codex'
      const profiles = resolveProfiles({ [route]: { apiKeyEnv: 'CODEX_TEST_KEY', baseURL } })
      const provider = profiles.get(route)!.piProvider!
      const model = provider.getModels().find(entry => entry.api === 'openai-codex-responses')!
      const send = vi.spyOn(provider, 'streamSimple').mockImplementation(() => { throw new Error('mock SDK boundary') })
      const adapter = new PiAiAdapter({
        profiles: () => profiles,
        resolveApiKey: () => Promise.resolve('test-key'),
        auth: memoryAuth(),
      })
      await drain(adapter, route, model.id)
      expect(send).toHaveBeenCalledOnce()
      expect(send.mock.calls[0]?.[0].baseUrl).toBe(baseURL)
      expect(send.mock.calls[0]?.[2]).toMatchObject({ transport: 'sse', sessionId: 'one-session' })
    } finally {
      lookup.mockRestore()
    }
  })

  it.each([
    [undefined, undefined, 'https://api.account.invalid'],
    ['https://api.account.invalid/', undefined, 'https://api.account.invalid'],
    ['https://api.account.invalid/other', undefined, undefined],
    ['https://gateway.invalid', undefined, undefined],
    ['https://gateway.invalid', 'explicit-key', 'https://gateway.invalid'],
  ] as const)('binds Copilot OAuth to its account endpoint for baseURL=%s key=%s', async (baseURL, key, expected) => {
    const route = 'github-copilot'
    const access = 'proxy-ep=proxy.account.invalid;'
    const profiles = resolveProfiles({ [route]: {
      ...baseURL === undefined ? {} : { baseURL },
      ...key === undefined ? {} : { apiKeyEnv: 'COPILOT_TEST_KEY' },
      headers: { 'X-Deployment': 'fixture' },
    } })
    const provider = profiles.get(route)!.piProvider!
    const model = provider.getModels().find(entry => entry.api === 'openai-responses')!
    const send = vi.spyOn(provider, 'streamSimple').mockImplementation(() => { throw new Error('mock SDK boundary') })
    const adapter = new PiAiAdapter({
      profiles: () => profiles,
      resolveApiKey: () => Promise.resolve(key),
      auth: memoryAuth({ [route]: { type: 'oauth', access, refresh: 'unused', expires: Date.now() + 3_600_000 } }),
    })
    const chunks = await drain(adapter, route, model.id)
    if (expected === undefined) {
      expect(send).not.toHaveBeenCalled()
      expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'error' } })
      expect(JSON.stringify(chunks)).not.toContain(access)
      return
    }
    expect(send).toHaveBeenCalledOnce()
    expect(send.mock.calls[0]?.[0].baseUrl).toBe(expected)
    expect(send.mock.calls[0]?.[2]).toMatchObject({ apiKey: key ?? access, headers: { 'x-deployment': 'fixture' } })
  })

  it('leaves HTTP transport to the AWS SDK for Bedrock', async () => {
    const profiles = resolveProfiles({ 'amazon-bedrock': { apiKeyEnv: 'BEDROCK_TEST_KEY' } })
    const provider = profiles.get('amazon-bedrock')!.piProvider!
    const model = provider.getModels().find(entry => entry.api === 'bedrock-converse-stream')!
    const dispatch = vi.spyOn(provider, 'streamSimple').mockImplementation(() => { throw new Error('mock SDK boundary') })
    const adapter = new PiAiAdapter({
      profiles: () => profiles,
      resolveApiKey: () => Promise.resolve('test-key'),
      auth: memoryAuth(),
    })
    await drain(adapter, provider.id, model.id)
    expect(dispatch).toHaveBeenCalledOnce()
    expect(dispatch.mock.calls[0]?.[2]).not.toHaveProperty('fetch')
  })

  it('pins one SDK attempt even when the installed provider currently defaults to zero retries', async () => {
    streamSimple.mockImplementation(() => { throw new Error('mock SDK boundary') })

    const chunks = await drain(gatewayAdapter())

    expect(streamSimple).toHaveBeenCalledOnce()
    expect(streamSimple.mock.calls[0]?.[2]).toMatchObject({ maxRetries: 0, apiKey: 'test-key' })
    // pi-ai reports a setup failure as a terminal in-stream error rather than
    // throwing, which the converter turns into the harness error finish.
    expect(chunks.at(-1)).toMatchObject({
      type: 'finish',
      reason: { kind: 'error', failure: { message: 'mock SDK boundary' } },
    })
  })

  it('dispatches a hand-declared route to the endpoint and model its configuration describes', async () => {
    streamSimple.mockImplementation(() => { throw new Error('mock SDK boundary') })

    await drain(gatewayAdapter())

    expect(streamSimple.mock.calls[0]?.[0]).toMatchObject({
      id: 'local-model',
      provider: 'local-gateway',
      api: 'openai-completions',
      baseUrl: 'http://127.0.0.1:9/v1',
      contextWindow: 8192,
      maxTokens: 1024,
    })
  })
})
