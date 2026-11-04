import { describe, expect, it, vi } from 'vitest'
import type { SettingsPathOpView } from '@deepseek-ai/dsh-api-remotes/client'
import { RemoteError, stubConfigForm, type StubConfigForm } from '@deepseek-ai/dsh-client-test-runtime'
import { WebSearchCardController, type WebProviderSelection } from '../src/client/web-search-card-controller.ts'

/** Make the stub behave like a Host that accepts every write. */
function acceptWrites<T>(host: StubConfigForm<T>): void {
  const section = (): Record<string, unknown> => ({ ...host.scope.getSnapshot().value as object })
  const layer = (): Record<string, unknown> => ({ ...host.scope.getSnapshot().user as object })
  host.mutate.mockImplementation((ops: readonly SettingsPathOpView[]) => {
    const value = { ...section() }
    const user = { ...layer() }
    for (const op of ops) {
      const field = op.path[0]!
      if (op.op === 'set') {
        value[field] = op.value
        user[field] = op.value
      } else {
        Reflect.deleteProperty(user, field)
        value[field] = (host.scope.getSnapshot().base as Record<string, unknown> | undefined)?.[field]
      }
    }
    host.publish({ value: value as T, user })
    return Promise.resolve(true)
  })
}

/** The card plugin's context, scripted down to the namespaces a card reaches. */
function ctxWith(namespaces: object) {
  return { remote: namespaces } as never
}

/** Two registered search providers, one of them without its key. */
const REGISTERED = {
  search: [{ id: 'exa', available: false }, { id: 'perplexity', available: true }],
  fetch: [{ id: 'http', available: true }],
}

/** The `web` namespace, answering with the given lists. */
function webApi(lists: typeof REGISTERED = REGISTERED) {
  return { providers: vi.fn(() => Promise.resolve({ ok: true as const, value: lists })) }
}

/** Shipped composition: no search provider named, local HTTP fetch. */
const SHIPPED_SELECTION: WebProviderSelection = { fetchProvider: 'http' }

/**
 * Mount the controller over a stub `web` scope.
 * @param options - whether the Host accepts writes, and a scripted context.
 * @returns the scope, the `web` Remote namespace, the controller, its face, and a state reader.
 */
function bench(options: { accept?: boolean; ctx?: never } = {}) {
  const web = stubConfigForm<WebProviderSelection>()
  if (options.accept === true) acceptWrites(web)
  const remoteWeb = webApi()
  const controller = new WebSearchCardController({ web: web.scope }, options.ctx ?? ctxWith({ web: remoteWeb }))
  const face = controller.inject()
  return { web, remoteWeb, controller, face, state: () => face.hooks.webSearchCard.getSnapshot() }
}

/** Selection layers a scenario overrides. */
type SelectionLayers = { value?: WebProviderSelection; base?: WebProviderSelection; user?: WebProviderSelection }

/** Serve the `web` section, with the shipped selection unless one is given. */
function serve(b: ReturnType<typeof bench>, selection: SelectionLayers = {}): void {
  b.web.publish({ status: 'ready', writable: true, value: SHIPPED_SELECTION, base: SHIPPED_SELECTION, user: {}, ...selection })
}

describe('WebSearchCardController provider lists', () => {
  it('lists the registered providers, marks one that cannot run, and keeps a configured one the Host lacks', async () => {
    const b = bench()
    serve(b, { value: { searchProvider: 'exa', fetchProvider: 'brave-fetch' } })
    await vi.waitFor(() => { expect(b.state().searchProvider.options).toHaveLength(2) })
    expect(b.state()).toMatchObject({
      available: true,
      searchProvider: {
        value: 'exa',
        automatic: true,
        options: [{ id: 'exa', status: 'not-ready' }, { id: 'perplexity', status: 'ready' }],
      },
      fetchProvider: {
        value: 'brave-fetch',
        automatic: false,
        options: [{ id: 'http', status: 'ready' }, { id: 'brave-fetch', status: 'not-loaded' }],
      },
    })
    b.controller.dispose()
  })

  it('shows only the configured providers when the Host list cannot be read', async () => {
    const providers = vi.fn(() => Promise.resolve({ ok: false as const, error: new RemoteError('gateway/internal', 'no provider', {}) }))
    const b = bench({ ctx: ctxWith({ web: { providers } }) })
    serve(b, { value: { searchProvider: 'exa', fetchProvider: 'http' } })
    await vi.waitFor(() => { expect(providers).toHaveBeenCalled() })
    await Promise.resolve()
    expect(b.state().searchProvider.options).toEqual([{ id: 'exa', status: 'unknown' }])
    expect(b.state().fetchProvider.options).toEqual([{ id: 'http', status: 'unknown' }])
    b.controller.dispose()
  })

  it('reads the list again when the page opens', async () => {
    const b = bench()
    serve(b)
    await vi.waitFor(() => { expect(b.remoteWeb.providers).toHaveBeenCalled() })
    const before = b.remoteWeb.providers.mock.calls.length
    b.controller.inject()
    expect(b.remoteWeb.providers.mock.calls.length).toBe(before + 1)
    b.controller.dispose()
  })

  it('reads the list again when the web section changes', () => {
    const b = bench()
    serve(b)
    const before = b.remoteWeb.providers.mock.calls.length
    b.web.publish({ value: { searchProvider: 'perplexity', fetchProvider: 'http' } })
    expect(b.remoteWeb.providers.mock.calls.length).toBe(before + 1)
    b.controller.dispose()
  })

  it('drops a list read that settles after a later one', async () => {
    type Answer = { ok: true; value: typeof REGISTERED }
    const answers: ((value: Answer) => void)[] = []
    const providers = vi.fn(() => new Promise<Answer>((resolve) => { answers.push(resolve) }))
    const b = bench({ ctx: ctxWith({ web: { providers } }) })
    serve(b)
    const stale = { search: [{ id: 'exa', available: true }], fetch: [{ id: 'http', available: true }] }
    answers[answers.length - 1]!({ ok: true, value: REGISTERED })
    await vi.waitFor(() => { expect(b.state().searchProvider.options).toHaveLength(2) })
    for (const answer of answers.slice(0, -1)) answer({ ok: true, value: stale })
    await Promise.resolve()
    await Promise.resolve()
    expect(b.state().searchProvider.options).toEqual([{ id: 'exa', status: 'not-ready' }, { id: 'perplexity', status: 'ready' }])
    b.controller.dispose()
  })

  it('clears back to the provider the deployment names', () => {
    const b = bench({ accept: true })
    const base = { searchProvider: 'perplexity', fetchProvider: 'http' }
    serve(b, { value: base, base })
    expect(b.state().searchProvider).toMatchObject({ value: 'perplexity', automatic: false })
    b.face.setProvider('searchProvider', 'exa')
    expect(b.state()).toMatchObject({ dirty: true, searchProvider: { value: 'exa', overridden: true } })
    b.face.setProvider('searchProvider', 'perplexity')
    expect(b.state()).toMatchObject({ dirty: false, searchProvider: { value: 'perplexity', overridden: false } })
    b.controller.dispose()
  })

  it('saves Perplexity search with HTTP fetch and clears back to Automatic', async () => {
    const b = bench({ accept: true })
    serve(b)
    b.face.setProvider('searchProvider', 'perplexity')
    expect(b.state()).toMatchObject({ dirty: true, searchProvider: { value: 'perplexity', overridden: true } })
    b.face.save()
    await vi.waitFor(() => { expect(b.state().dirty).toBe(false) })
    // Only the field that changed is written; the fetch provider keeps its value.
    expect(b.web.mutate).toHaveBeenLastCalledWith([{ op: 'set', path: ['searchProvider'], value: 'perplexity' }], undefined)
    expect(b.state()).toMatchObject({ searchProvider: { value: 'perplexity' }, fetchProvider: { value: 'http' } })
    b.face.setProvider('searchProvider', '')
    b.face.save()
    await vi.waitFor(() => { expect(b.state().dirty).toBe(false) })
    expect(b.web.mutate).toHaveBeenLastCalledWith([{ op: 'unset', path: ['searchProvider'] }], undefined)
    expect(b.state()).toMatchObject({ searchProvider: { value: '', overridden: false, automatic: true } })
    b.controller.dispose()
  })

  it('stages both lists, discards them, and saves them together', async () => {
    const b = bench({ accept: true })
    serve(b)
    b.face.setProvider('searchProvider', 'perplexity')
    b.face.setProvider('fetchProvider', 'brave-fetch')
    expect(b.state()).toMatchObject({ dirty: true, fetchProvider: { value: 'brave-fetch' } })
    b.face.discard()
    expect(b.state()).toMatchObject({ dirty: false, searchProvider: { value: '' }, fetchProvider: { value: 'http' } })
    expect(b.web.mutate).not.toHaveBeenCalled()
    b.face.setProvider('searchProvider', 'perplexity')
    b.face.setProvider('fetchProvider', 'brave-fetch')
    b.face.save()
    await vi.waitFor(() => { expect(b.state().dirty).toBe(false) })
    expect(b.web.mutate).toHaveBeenLastCalledWith([
      { op: 'set', path: ['searchProvider'], value: 'perplexity' },
      { op: 'set', path: ['fetchProvider'], value: 'brave-fetch' },
    ], undefined)
    b.controller.dispose()
  })

  it('keeps the selection staged when the Host refuses the save', async () => {
    const b = bench({ accept: true })
    serve(b)
    b.web.mutate.mockImplementation(() => Promise.resolve(false))
    b.face.setProvider('searchProvider', 'perplexity')
    b.face.save()
    await vi.waitFor(() => { expect(b.state().failed).toBe(true) })
    expect(b.state()).toMatchObject({ dirty: true, searchProvider: { value: 'perplexity' } })
    b.controller.dispose()
  })

  it('saves nothing before web is served, with nothing staged, or while a save runs', async () => {
    const b = bench({ accept: true })
    b.face.save()
    expect(b.state().available).toBe(false)
    serve(b)
    b.face.save()
    expect(b.web.mutate).not.toHaveBeenCalled()
    let release: (accepted: boolean) => void = () => {}
    b.web.mutate.mockImplementation(() => new Promise<boolean>((resolve) => { release = resolve }))
    b.face.setProvider('searchProvider', 'perplexity')
    b.face.save()
    await vi.waitFor(() => { expect(b.state().saving).toBe(true) })
    b.face.save()
    release(true)
    await vi.waitFor(() => { expect(b.state().saving).toBe(false) })
    expect(b.web.mutate).toHaveBeenCalledTimes(1)
    b.controller.dispose()
  })

  it('releases every subscription on dispose', () => {
    const b = bench()
    serve(b)
    b.controller.dispose()
    expect(b.web.listenerCount()).toBe(0)
  })
})
