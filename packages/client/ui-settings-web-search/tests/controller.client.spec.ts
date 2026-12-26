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

/** A Host with two providers for each capability, in registration order. */
const PROVIDERS = {
  search: [{ id: 'index' }, { id: 'docs' }],
  fetch: [{ id: 'http' }, { id: 'reader' }],
}

type ProviderEntry = { id: string; title?: string; description?: { en: string; [locale: string]: string } }
type ProviderList = { search: ProviderEntry[]; fetch: ProviderEntry[] }
type ProviderResponse = { ok: true; value: ProviderList } | { ok: false; error: RemoteError }

const DEFAULT_SELECTION = { searchProvider: 'index', fetchProvider: 'http' }
const WITH_PLUGINS = {
  search: [...PROVIDERS.search, { id: 'exa' }],
  fetch: [...PROVIDERS.fetch, { id: 'jina' }],
}

function bench(options: { accept?: boolean; ctx?: never } = {}) {
  const web = stubConfigForm<WebProviderSelection>()
  if (options.accept === true) acceptWrites(web)
  const listProviders = vi.fn((): Promise<ProviderResponse> => Promise.resolve({ ok: true, value: PROVIDERS }))
  const controller = new WebSearchCardController(web.scope, options.ctx ?? ctxWith({ web: { listProviders } }))
  const face = controller.inject()
  return { web, listProviders, controller, face, state: () => face.hooks.webSearchCard.getSnapshot() }
}

/** Selection layers a scenario overrides. */
type SelectionLayers = { value?: WebProviderSelection; base?: WebProviderSelection; user?: WebProviderSelection }

function serve(b: ReturnType<typeof bench>, selection: SelectionLayers = {}): void {
  b.web.publish({ status: 'ready', writable: true, value: DEFAULT_SELECTION, base: DEFAULT_SELECTION, user: {}, ...selection })
}

describe('WebSearchCardController providers', () => {
  it('preserves the registration order, titles and localized descriptions without pinning a provider', async () => {
    const b = bench()
    try {
      const description = { en: 'Index search', zh: '索引搜索' }
      b.listProviders.mockResolvedValue({
        ok: true, value: { search: [{ id: 'docs' }, { id: 'index', title: 'Index', description }], fetch: [] },
      })
      serve(b, { value: {}, base: {} })
      await vi.waitFor(() => { expect(b.state().search.options).toHaveLength(2) })
      expect(b.state().search).toEqual({
        selected: '', auto: true, empty: false,
        options: [{ id: 'docs', missing: false }, { id: 'index', title: 'Index', description, missing: false }],
      })
      expect(b.state().fetch).toEqual({ selected: '', auto: true, empty: true, options: [] })
      expect(b.state().dirty).toBe(false)
    } finally { b.controller.dispose() }
  })

  it('resolves a provider description through the locale service', () => {
    const listProviders = vi.fn(() => Promise.resolve({ ok: true, value: PROVIDERS }))
    const resolveText = vi.fn(() => 'resolved')
    const b = bench({ ctx: { remote: { web: { listProviders } }, locale: { resolveText } } as never })
    try {
      const description = { en: 'English.', zh: '中文' }
      expect(b.face.resolveText(description)).toBe('resolved')
      expect(resolveText).toHaveBeenCalledExactlyOnceWith(description)
    } finally { b.controller.dispose() }
  })

  it('adds a selected provider the Host does not register without changing the selection', async () => {
    const b = bench()
    try {
      serve(b, { value: { searchProvider: 'perplexity', fetchProvider: 'jina' } })
      await vi.waitFor(() => { expect(b.listProviders).toHaveBeenCalled() })
      await vi.waitFor(() => { expect(b.state().search.options).toHaveLength(3) })
      expect(b.state().search).toMatchObject({ selected: 'perplexity', options: [{}, {}, { id: 'perplexity', missing: true }] })
      expect(b.state().fetch).toMatchObject({ selected: 'jina', options: [{}, {}, { id: 'jina', missing: true }] })
      expect(b.state().dirty).toBe(false)
    } finally { b.controller.dispose() }
  })

  it('keeps the last list when a provider read fails', async () => {
    const b = bench()
    try {
      b.listProviders.mockResolvedValue({ ok: true, value: WITH_PLUGINS })
      serve(b, { value: { searchProvider: 'exa' } })
      await vi.waitFor(() => { expect(b.state().search.options).toHaveLength(3) })
      b.listProviders.mockResolvedValueOnce({ ok: false, error: new RemoteError('gateway/internal', 'down', {}) })
      b.controller.refreshProviders()
      await vi.waitFor(() => { expect(b.listProviders).toHaveBeenCalledTimes(3) })
      await vi.waitFor(() => { expect(b.state().providersFailed).toBe(true) })
      expect(b.state().search.options.map(option => option.id)).toEqual(['index', 'docs', 'exa'])
      b.face.retryProviders()
      expect(b.state().providersRetrying).toBe(true)
      await vi.waitFor(() => { expect(b.state().providersFailed).toBe(false) })
      expect(b.state().providersRetrying).toBe(false)
      expect(b.listProviders).toHaveBeenCalledTimes(4)
    } finally { b.controller.dispose() }
  })

  it('reports a failed first read without claiming the menu is complete, and recovers on retry', async () => {
    const b = bench()
    try {
      b.listProviders.mockResolvedValue({ ok: false, error: new RemoteError('gateway/internal', 'down', {}) })
      b.controller.refreshProviders()
      serve(b, { value: { searchProvider: 'exa', fetchProvider: 'http' } })
      await vi.waitFor(() => { expect(b.state().providersFailed).toBe(true) })
      expect(b.state().search).toMatchObject({ options: [{ id: 'exa', missing: false }] })
      expect(b.state().fetch).toMatchObject({ options: [{ id: 'http', missing: false }] })
      b.listProviders.mockResolvedValue({ ok: true, value: WITH_PLUGINS })
      b.face.retryProviders()
      await vi.waitFor(() => { expect(b.state()).toMatchObject({ providersFailed: false, search: { selected: 'exa' } }) })
      expect(b.state().search.options).toHaveLength(3)
    } finally { b.controller.dispose() }
  })

  it('ignores a failure answered for a superseded read', async () => {
    const stale = Promise.withResolvers<ProviderResponse>()
    const b = bench()
    try {
      serve(b)
      b.listProviders.mockImplementationOnce(() => stale.promise)
      b.controller.refreshProviders()
      b.face.retryProviders()
      await vi.waitFor(() => { expect(b.state().fetch.options).toHaveLength(2) })
      stale.resolve({ ok: false, error: new RemoteError('gateway/internal', 'down', {}) })
      await Promise.resolve()
      expect(b.state().providersFailed).toBe(false)
    } finally { b.controller.dispose() }
  })

  it('renders an unread list as the selected id alone', () => {
    const listProviders = vi.fn(() => new Promise<ProviderResponse>(() => {}))
    const b = bench({ ctx: ctxWith({ web: { listProviders } }) })
    try {
      serve(b, { value: { searchProvider: 'exa', fetchProvider: 'http' } })
      expect(b.state().search).toMatchObject({ options: [{ id: 'exa', missing: false }] })
      expect(b.state().fetch).toMatchObject({ options: [{ id: 'http', missing: false }] })
      b.web.publish({ value: { fetchProvider: 'jina' } })
      expect(b.state().search).toMatchObject({ selected: '', options: [] })
      expect(b.state().fetch).toMatchObject({ options: [{ id: 'jina', missing: false }] })
    } finally { b.controller.dispose() }
  })

  it('publishes only the latest provider read', async () => {
    const stale = Promise.withResolvers<ProviderResponse>()
    const b = bench()
    try {
      serve(b)
      b.listProviders.mockImplementationOnce(() => stale.promise)
      b.controller.refreshProviders()
      b.listProviders.mockResolvedValueOnce({ ok: true, value: { search: [{ id: 'exa' }], fetch: [] } })
      b.controller.refreshProviders()
      await vi.waitFor(() => { expect(b.state().search.options.map(option => option.id)).toEqual(['exa', 'index']) })
      stale.resolve({ ok: true, value: PROVIDERS })
      await Promise.resolve()
      expect(b.state().search.options.map(option => option.id)).toEqual(['exa', 'index'])
    } finally { b.controller.dispose() }
  })

  it('re-reads the providers when the Host starts serving the selection', async () => {
    const b = bench()
    try {
      await Promise.resolve()
      expect(b.listProviders).toHaveBeenCalledTimes(1)
      serve(b)
      expect(b.listProviders).toHaveBeenCalledTimes(2)
      serve(b)
      expect(b.listProviders).toHaveBeenCalledTimes(2)
      b.web.publish({ status: 'unavailable' })
      b.web.publish({ status: 'ready' })
      expect(b.listProviders).toHaveBeenCalledTimes(3)
    } finally { b.controller.dispose() }
  })
})

describe('WebSearchCardController provider selection', () => {
  it('selects Search and Fetch independently and clears a selection back to the composed default', async () => {
    const b = bench({ accept: true })
    try {
      b.listProviders.mockResolvedValue({ ok: true, value: WITH_PLUGINS })
      serve(b)
      await vi.waitFor(() => { expect(b.state().search.options).toHaveLength(3) })
      expect(b.state()).toMatchObject({ search: { selected: 'index' }, fetch: { selected: 'http' } })
      b.face.selectProvider('searchProvider', 'exa')
      expect(b.state()).toMatchObject({ dirty: true, search: { selected: 'exa' }, fetch: { selected: 'http' } })
      expect(b.web.mutate).not.toHaveBeenCalled()
      b.face.discard()
      expect(b.state().search.selected).toBe('index')
      b.face.selectProvider('searchProvider', 'exa')
      b.face.save()
      await vi.waitFor(() => { expect(b.state().dirty).toBe(false) })
      expect(b.web.mutate).toHaveBeenLastCalledWith([{ op: 'set', path: ['searchProvider'], value: 'exa' }], undefined)
      b.face.selectProvider('fetchProvider', 'reader')
      b.face.save()
      await vi.waitFor(() => { expect(b.state().dirty).toBe(false) })
      expect(b.web.mutate).toHaveBeenLastCalledWith([{ op: 'set', path: ['fetchProvider'], value: 'reader' }], undefined)
      b.face.selectProvider('searchProvider', 'index')
      b.face.selectProvider('fetchProvider', 'http')
      b.face.save()
      await vi.waitFor(() => { expect(b.state().dirty).toBe(false) })
      expect(b.web.mutate).toHaveBeenLastCalledWith([
        { op: 'unset', path: ['searchProvider'] },
        { op: 'unset', path: ['fetchProvider'] },
      ], undefined)
    } finally { b.controller.dispose() }
  })

  it('retains a rejected selection for correction or discard', async () => {
    const b = bench()
    try {
      b.web.mutate.mockResolvedValue(false)
      serve(b)
      b.face.selectProvider('searchProvider', 'docs')
      b.face.save()
      await vi.waitFor(() => { expect(b.state().failed).toBe(true) })
      expect(b.state().search.selected).toBe('docs')
      b.face.discard()
      expect(b.state()).toMatchObject({ dirty: false, failed: false, search: { selected: 'index' } })
    } finally { b.controller.dispose() }
  })

  it('releases every subscription and ignores late reads on dispose', async () => {
    const b = bench()
    serve(b)
    b.controller.dispose()
    await Promise.resolve()
    expect(b.web.listenerCount()).toBe(0)
    expect(b.state().search.options).toEqual([{ id: 'index', missing: false }])
    b.controller.refreshProviders()
    expect(b.listProviders).toHaveBeenCalledTimes(2)
  })
})

describe('WebSearchCardController automatic selection', () => {
  it('offers automatic selection only where the deployment composes no provider, and returns to it', async () => {
    const b = bench({ accept: true })
    try {
      serve(b, { value: { fetchProvider: 'http' }, base: { fetchProvider: 'http' } })
      expect(b.state()).toMatchObject({ search: { selected: '', auto: true }, fetch: { selected: 'http', auto: false } })
      b.face.selectProvider('searchProvider', 'index')
      b.face.selectProvider('searchProvider', '')
      expect(b.state()).toMatchObject({ dirty: false, search: { selected: '' } })
      b.face.selectProvider('searchProvider', 'index')
      b.face.save()
      await vi.waitFor(() => { expect(b.state().dirty).toBe(false) })
      expect(b.web.mutate).toHaveBeenLastCalledWith([{ op: 'set', path: ['searchProvider'], value: 'index' }], undefined)
      expect(b.state().search).toMatchObject({ selected: 'index', auto: true })
      b.face.selectProvider('searchProvider', '')
      expect(b.state()).toMatchObject({ dirty: true, search: { selected: '' } })
      b.face.save()
      await vi.waitFor(() => { expect(b.state().dirty).toBe(false) })
      expect(b.web.mutate).toHaveBeenLastCalledWith([{ op: 'unset', path: ['searchProvider'] }], undefined)
      expect(b.state().search).toMatchObject({ selected: '', auto: true })
    } finally { b.controller.dispose() }
  })
})
