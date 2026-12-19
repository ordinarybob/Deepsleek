// @vitest-environment jsdom
/** The web search and fetch page as the Plugins page renders it: two provider menus and their registration details. */

import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives/client'
import { WebSearchCard, type WebSearchCardProps } from '../src/client/WebSearchCard.tsx'
import type { WebProviderOption, WebSearchCardState } from '../src/client/web-search-card-controller.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = ((key: keyof typeof en, params?: Record<string, unknown>) =>
  en[key].replace(/\{(\w+)\}/g, (match, name: string) => params !== undefined && name in params ? String(params[name]) : match)) as WebSearchCardProps['t']

const settled: SettingsFormShell = { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false }

const SEARCH_OPTIONS: WebProviderOption[] = [
  { id: 'index', title: 'Index', description: { en: 'Search the index.', zh: '搜索索引' }, missing: false },
  { id: 'docs', missing: false },
]
const FETCH_OPTIONS: WebProviderOption[] = [
  { id: 'http', description: { en: 'Direct fetch description.', zh: '本机获取说明' }, missing: false },
  { id: 'reader', title: 'Reader', missing: false },
]

/** The locale service's resolution, with Chinese active. */
const resolveText = vi.fn((text: string | { en: string; [locale: string]: string }) => typeof text === 'string' ? text : text.zh ?? text.en)

/** A Host with one explicit selection per capability. */
function served(): WebSearchCardState {
  return {
    ...settled,
    providersFailed: false,
    search: { selected: 'index', options: SEARCH_OPTIONS, auto: false, empty: false },
    fetch: { selected: 'http', options: FETCH_OPTIONS, auto: false, empty: false },
  }
}

function cardActions() {
  return {
    selectProvider: vi.fn(), retryProviders: vi.fn(), save: vi.fn(), discard: vi.fn(),
  }
}

function renderPage(state: WebSearchCardState = served(), view: 'page' | 'summary' = 'page') {
  const store = createSnapshotStore<WebSearchCardState>(state)
  const actions = cardActions()
  const props = { ...actions, view, t, resolveText, useWebSearchCard: bindSnapshotSelector(store) } as WebSearchCardProps
  render(<WebSearchCard {...props} />)
  return { actions, store }
}

/** The provider menus, named by their section title followed by the selected provider. */
const searchMenu = () => screen.getByRole('button', { name: new RegExp(`^${en.searchSection} `) })
const fetchMenu = () => screen.getByRole('button', { name: new RegExp(`^${en.fetchSection} `) })
const region = (name: string) => within(screen.getByRole('region', { name }))
/** The text of every paragraph in a section, in order. */
const paragraphs = (name: string) => [...screen.getByRole('region', { name }).querySelectorAll('p')].map(node => node.textContent)

describe('WebSearchCard', () => {
  it('renders its one-liner alone in the summary view', () => {
    renderPage(served(), 'summary')
    expect(document.body.textContent).toBe(en.description)
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('titles the page and its two sections by the provider each one picks', () => {
    renderPage()
    expect(en.title).toBe('Web search and fetch')
    expect(zh.title).toBe('网页搜索与获取')
    expect([en.searchSection, en.fetchSection]).toEqual(['Web search provider', 'Web fetch provider'])
    expect([zh.searchSection, zh.fetchSection]).toEqual(['网页搜索提供方', '网页获取提供方'])
    expect(screen.getByRole('heading', { name: en.searchSection })).toBeTruthy()
    expect(screen.getByRole('heading', { name: en.fetchSection })).toBeTruthy()
    expect(screen.getByRole('region', { name: en.searchSection })).toBeTruthy()
    expect(screen.getByRole('region', { name: en.fetchSection })).toBeTruthy()
  })

  it('names each provider menu by its section title and the selected provider, with no label of its own', () => {
    renderPage()
    expect(searchMenu().getAttribute('aria-labelledby')).toBe('plugin-config-web-search-section plugin-config-web-search-provider-value')
    expect(screen.getByRole('button', { name: `${en.searchSection} Index` })).toBe(searchMenu())
    expect(screen.getByRole('button', { name: `${en.fetchSection} ${en.providerLocal}` })).toBe(fetchMenu())
    for (const title of [en.searchSection, en.fetchSection]) expect(screen.getAllByText(title)).toHaveLength(1)
    expect(document.querySelectorAll('label[for="plugin-config-web-search-provider"], label[for="plugin-config-web-fetch-provider"]')).toHaveLength(0)
  })

  it('selects a provider from the menu and leaves the current one alone', () => {
    const { actions } = renderPage()
    fireEvent.click(searchMenu())
    expect(searchMenu().getAttribute('aria-expanded')).toBe('true')
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual(['Index', 'docs'])
    fireEvent.click(screen.getByRole('menuitem', { name: 'Index' }))
    expect(screen.queryByRole('menuitem')).toBeNull()
    fireEvent.click(fetchMenu())
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([en.providerLocal, 'Reader'])
    fireEvent.click(screen.getByRole('menuitem', { name: en.providerLocal }))
    expect(actions.selectProvider).not.toHaveBeenCalled()
    fireEvent.click(fetchMenu())
    fireEvent.click(screen.getByRole('menuitem', { name: 'Reader' }))
    expect(actions.selectProvider).toHaveBeenLastCalledWith('fetchProvider', 'reader')
    expect(actions.save).not.toHaveBeenCalled()
  })

  it('shows each selected provider’s localized description as plain text', () => {
    renderPage()
    expect(paragraphs(en.fetchSection)).toEqual(['本机获取说明'])
    expect(paragraphs(en.searchSection)).toEqual(['搜索索引'])
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('closes an open menu without selecting on Escape', () => {
    const { actions } = renderPage()
    fireEvent.click(searchMenu())
    fireEvent.keyDown(screen.getAllByRole('menuitem')[0]!, { key: 'Escape' })
    expect(screen.queryByRole('menuitem')).toBeNull()
    expect(actions.selectProvider).not.toHaveBeenCalled()
  })

  it('names plugin providers by title or id, and marks a selection the Host does not register', () => {
    const base = served()
    renderPage({
      ...base,
      search: {
        selected: 'perplexity', auto: false, empty: false,
        options: [...SEARCH_OPTIONS, { id: 'exa', title: 'Exa', missing: false }, { id: 'perplexity', missing: true }],
      },
      fetch: {
        selected: 'jina', auto: false, empty: false,
        options: [...FETCH_OPTIONS, { id: 'jina', missing: false }],
      },
    })
    expect(searchMenu().textContent).toBe('perplexity (not loaded)')
    expect(zh.providerMissing).toBe('{id}（未加载）')
    expect(fetchMenu().textContent).toBe('jina')
    fireEvent.click(searchMenu())
    expect(screen.getAllByRole('menuitem').map(item => item.textContent))
      .toEqual(['Index', 'docs', 'Exa', 'perplexity (not loaded)'])
  })

  it('offers automatic selection where the deployment composes no provider', () => {
    const base = served()
    const { actions } = renderPage({
      ...base,
      search: { ...base.search, auto: true },
      fetch: { ...base.fetch, selected: '', auto: true },
    })
    expect(fetchMenu().textContent).toBe(en.providerAuto)
    fireEvent.click(searchMenu())
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([en.providerAuto, 'Index', 'docs'])
    fireEvent.click(screen.getByRole('menuitem', { name: en.providerAuto }))
    expect(actions.selectProvider).toHaveBeenCalledWith('searchProvider', '')
    fireEvent.click(fetchMenu())
    fireEvent.click(screen.getByRole('menuitem', { name: en.providerAuto }))
    expect(actions.selectProvider).toHaveBeenCalledTimes(1)
  })

  it('explains automatic selection without a default or a registered provider', () => {
    renderPage({
      ...served(),
      search: { selected: '', auto: true, empty: true, options: [] },
      fetch: { selected: '', auto: true, empty: false, options: FETCH_OPTIONS },
    })
    expect(searchMenu().textContent).toBe(en.providerAuto)
    expect(searchMenu()).toHaveProperty('disabled', true)
    expect(paragraphs(en.searchSection)).toEqual([en.noProviders])
    expect(paragraphs(en.fetchSection)).toEqual([en.autoHint])
  })

  it('reports a failed provider list read in each section and retries it', () => {
    const { actions } = renderPage({ ...served(), providersFailed: true })
    for (const name of [en.searchSection, en.fetchSection]) {
      expect(region(name).getByRole('status').textContent).toBe(`${en.providersFailed}${en.retry}`)
      fireEvent.click(region(name).getByRole('button', { name: en.retry }))
    }
    expect(zh.providersFailed).toBe('无法读取提供方列表，此菜单可能不完整')
    expect(actions.retryProviders).toHaveBeenCalledTimes(2)
    expect(searchMenu().textContent).toBe('Index')
  })

  it('shows no provider list notice while the list read succeeds', () => {
    renderPage()
    expect(screen.queryByRole('status')).toBeNull()
    expect(screen.queryByRole('button', { name: en.retry })).toBeNull()
  })

  it.each([{ writable: false }, { saving: true }])('locks the menus when the form cannot be edited: %j', (state) => {
    renderPage({ ...served(), ...state })
    expect(searchMenu()).toHaveProperty('disabled', true)
    expect(fetchMenu()).toHaveProperty('disabled', true)
    fireEvent.click(searchMenu())
    expect(screen.queryByRole('menuitem')).toBeNull()
    expect(searchMenu().getAttribute('aria-expanded')).toBe('false')
  })

  it('closes an open menu and reports it collapsed when the menus lock', () => {
    const { store } = renderPage()
    fireEvent.click(searchMenu())
    expect(screen.getAllByRole('menuitem')).toHaveLength(2)
    act(() => { store.set({ ...served(), saving: true }) })
    expect(screen.queryByRole('menuitem')).toBeNull()
    expect(searchMenu().getAttribute('aria-expanded')).toBe('false')
  })
})
