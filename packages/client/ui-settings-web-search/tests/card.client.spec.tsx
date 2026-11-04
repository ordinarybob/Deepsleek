// @vitest-environment jsdom
/** The web-search page as the Plugins page renders it: its provider lists, key control, two fields, and their resets. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsFieldState, SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives'
import { WebSearchCard, type WebSearchCardProps } from '../src/client/WebSearchCard.tsx'
import type { WebProviderChoice, WebSearchCardState } from '../src/client/web-search-card-controller.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en) => en[key]

const settled: SettingsFormShell = { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false }

function field(text: string, rest: Partial<SettingsFieldState> = {}): SettingsFieldState {
  return { text, overridden: false, invalid: false, ...rest }
}

const endpoints = {
  messages: field(''),
  api: field('https://api.deepseek.com/v1/tools'),
}

/** The lists a desktop Host offers, with Exa loaded but given no key. */
function searchChoice(value = 'deepseek-official'): WebProviderChoice {
  return {
    value,
    overridden: value !== 'deepseek-official',
    options: [
      { id: 'deepseek-official', status: 'ready' }, { id: 'deepseek-search-api', status: 'ready' }, { id: 'exa', status: 'not-ready' },
    ],
  }
}

const fetchChoice: WebProviderChoice = {
  value: 'http', overridden: false, options: [{ id: 'deepseek-fetch-api', status: 'ready' }, { id: 'http', status: 'ready' }],
}

function cardActions() {
  return { edit: vi.fn(), resetField: vi.fn(), setProvider: vi.fn(), save: vi.fn(), discard: vi.fn() }
}

function cardState(state: Partial<WebSearchCardState> = {}): WebSearchCardState {
  return {
    ...settled,
    providersAvailable: true,
    providersBlocked: state.invalid === true || state.failed === true,
    searchProvider: searchChoice(),
    fetchProvider: fetchChoice,
    section: 'messages',
    baseURL: state.section === 'api' ? endpoints.api : endpoints.messages,
    maxUses: field('5'),
    count: field('10'),
    apiKey: field(''),
    apiKeyConfigured: false,
    apiKeyWritable: true,
    ...state,
  }
}

describe('WebSearchCard', () => {
  function renderWebSearch(state: Partial<WebSearchCardState> = {}) {
    const store = createSnapshotStore<WebSearchCardState>(cardState(state))
    const actions = cardActions()
    const props = { ...actions, view: 'page', t, useWebSearchCard: bindSnapshotSelector(store) } as WebSearchCardProps
    render(<WebSearchCard {...props} />)
    return actions
  }

  it('renders its one-liner alone in the summary view', () => {
    const store = createSnapshotStore<WebSearchCardState>(cardState())
    const props = { ...cardActions(), view: 'summary', t, useWebSearchCard: bindSnapshotSelector(store) } as WebSearchCardProps
    render(<WebSearchCard {...props} />)

    expect(document.body.textContent).toBe(en.description)
    expect(screen.queryByLabelText(en.apiKey)).toBeNull()
  })

  it('reports whether a key is configured without ever showing one', () => {
    renderWebSearch({ apiKeyConfigured: true })

    expect(screen.getByText(en.apiKeySet)).toBeTruthy()
    expect(screen.getByLabelText(en.apiKey)).toHaveProperty('type', 'password')
  })

  it('keeps the key control usable while the settings document is read-only', () => {
    const actions = renderWebSearch({ writable: false })

    const key = screen.getByLabelText(en.apiKey)
    expect(key).toHaveProperty('disabled', false)
    expect(screen.getByLabelText(en.baseUrl)).toHaveProperty('disabled', true)
    expect(screen.getByLabelText(en.searchProvider)).toHaveProperty('disabled', true)

    fireEvent.change(key, { target: { value: 'ds-secret' } })

    expect(actions.edit).toHaveBeenCalledWith('apiKey', 'ds-secret')
  })

  it('disables the key control when the reference itself is not writable', () => {
    // A key coming from the process environment: the settings document is
    // writable, the credential is not.
    renderWebSearch({ apiKeyConfigured: true, apiKeyWritable: false })

    expect(screen.getByLabelText(en.apiKey)).toHaveProperty('disabled', true)
    expect(screen.getByLabelText(en.baseUrl)).toHaveProperty('disabled', false)
  })

  it('stages the endpoint, the search budget, and their resets', () => {
    const actions = renderWebSearch({
      baseURL: { ...endpoints.messages, ...field('https://search.test/v1', { overridden: true }) },
      maxUses: field('3', { overridden: true }),
    })

    fireEvent.change(screen.getByLabelText(en.baseUrl), { target: { value: 'https://other.test' } })
    fireEvent.change(screen.getByLabelText(en.maxUses), { target: { value: '4' } })
    const resets = screen.getAllByRole('button', { name: en.reset })
    expect(resets).toHaveLength(2)
    for (const reset of resets) fireEvent.click(reset)

    expect(actions.edit.mock.calls).toEqual([
      ['baseURL', 'https://other.test'],
      ['maxUses', '4'],
    ])
    expect(actions.resetField.mock.calls).toEqual([['baseURL'], ['maxUses']])
  })

  it.each([
    ['messages', en.baseUrl, ''],
    ['api', en.searchApiBaseUrl, 'https://api.deepseek.com/v1/tools'],
  ] as const)('shows the %s endpoint and offers no reset before an override', (section, label, value) => {
    const actions = renderWebSearch({ section })
    const input = screen.getByLabelText(label)
    expect(input).toHaveProperty('value', value)
    expect(screen.queryByText(en.overridden)).toBeNull()
    expect(screen.queryByRole('button', { name: en.reset })).toBeNull()
    fireEvent.change(input, { target: { value: 'https://custom.test' } })
    expect(actions.edit).toHaveBeenCalledWith('baseURL', 'https://custom.test')
  })

  it('lists the registered providers, marks the ones that cannot run, and stages a choice', () => {
    const actions = renderWebSearch({
      fetchProvider: { ...fetchChoice, value: 'brave-fetch', options: [...fetchChoice.options, { id: 'brave-fetch', status: 'not-loaded' }] },
    })
    const search = screen.getByLabelText(en.searchProvider) as HTMLSelectElement
    expect(search.value).toBe('deepseek-official')
    expect([...search.options].map(option => option.textContent))
      .toEqual(['deepseek-official', 'deepseek-search-api', `exa (${en.providerNotReady})`])
    const fetch = screen.getByLabelText(en.fetchProvider) as HTMLSelectElement
    expect([...fetch.options].map(option => option.textContent))
      .toEqual(['deepseek-fetch-api', 'http', `brave-fetch (${en.providerNotLoaded})`])
    fireEvent.change(search, { target: { value: 'exa' } })
    fireEvent.change(fetch, { target: { value: 'http' } })
    expect(actions.setProvider.mock.calls).toEqual([['searchProvider', 'exa'], ['fetchProvider', 'http']])
    expect(actions.save).not.toHaveBeenCalled()
    expect(zh.searchProvider).toBe('搜索提供方')
  })

  it('offers the automatic choice only while no layer names a provider', () => {
    renderWebSearch({ searchProvider: { ...searchChoice(), value: '' } })
    const search = screen.getByLabelText(en.searchProvider) as HTMLSelectElement
    expect(search.value).toBe('')
    expect(search.options[0]?.textContent).toBe(en.providerAutomatic)
    expect((screen.getByLabelText(en.fetchProvider) as HTMLSelectElement).options).toHaveLength(2)
  })

  it('shows no DeepSeek field for a provider of another vendor', () => {
    renderWebSearch({ section: 'none', searchProvider: searchChoice('exa') })
    expect(screen.getByText(en.noProviderSettings)).toBeTruthy()
    expect(screen.queryByLabelText(en.apiKey)).toBeNull()
    expect(screen.queryByLabelText(en.baseUrl)).toBeNull()
    expect(screen.queryByLabelText(en.maxUses)).toBeNull()
  })

  it('links the list hint to the localized search and fetch guide', () => {
    renderWebSearch()
    const guide = screen.getByRole('link', { name: en.searchGuide })
    expect(guide).toHaveProperty('href', en.searchGuideUrl)
    expect(guide.getAttribute('target')).toBe('_blank')
    expect(guide.getAttribute('rel')).toBe('noopener noreferrer')
    expect(guide.parentElement?.textContent).toBe(`${en.providersHint}${en.searchGuide}`)
    expect(zh.searchGuideUrl).toBe('https://api-docs.deepseek.com/zh-cn/guides/search')
  })

  it('omits the lists while the Host serves no provider selection', () => {
    renderWebSearch({ providersAvailable: false })
    expect(screen.queryByLabelText(en.searchProvider)).toBeNull()
    expect(screen.queryByRole('link', { name: en.searchGuide })).toBeNull()
    expect(screen.getByLabelText(en.maxUses)).toBeTruthy()
  })

  it.each([{ invalid: true }, { failed: true }, { saving: true }])('keeps invalid or unsaved failures visible while the lists are locked: %j', (state) => {
    renderWebSearch(state)
    expect(screen.getByLabelText(en.searchProvider)).toHaveProperty('disabled', true)
    expect(screen.getByLabelText(en.fetchProvider)).toHaveProperty('disabled', true)
    expect(screen.getByLabelText(en.maxUses)).toBeTruthy()
  })

  it('explains the supported result count and blocks saving an invalid draft', () => {
    renderWebSearch({ section: 'api', count: field('51', { invalid: true }), invalid: true, dirty: true })
    expect(screen.getByText(en.invalidCount)).toBeTruthy()
    expect(screen.getByLabelText(en.count).getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByRole('button', { name: en.save })).toHaveProperty('disabled', true)
  })

  it('edits the Search API endpoint and result count while the Search API is selected', () => {
    const actions = renderWebSearch({ section: 'api', searchProvider: searchChoice('deepseek-search-api'), count: field('20', { overridden: true }) })
    expect(screen.queryByLabelText(en.maxUses)).toBeNull()
    expect(screen.getByLabelText(en.count)).toHaveProperty('value', '20')
    expect(screen.getByText(en.countHint)).toBeTruthy()
    expect(screen.getByText(en.searchApiBaseUrlHint)).toBeTruthy()
    expect(screen.queryByText(en.baseUrlHint)).toBeNull()
    expect(screen.getByLabelText(en.searchApiBaseUrl)).toHaveProperty('value', 'https://api.deepseek.com/v1/tools')
    fireEvent.change(screen.getByLabelText(en.searchApiBaseUrl), { target: { value: 'https://other.test' } })
    fireEvent.change(screen.getByLabelText(en.count), { target: { value: '30' } })
    fireEvent.click(screen.getByRole('button', { name: en.reset }))
    fireEvent.change(screen.getByLabelText(en.searchProvider), { target: { value: 'deepseek-official' } })
    expect(actions.edit.mock.calls).toEqual([['baseURL', 'https://other.test'], ['count', '30']])
    expect(actions.resetField.mock.calls).toEqual([['count']])
    expect(actions.setProvider).toHaveBeenCalledWith('searchProvider', 'deepseek-official')
  })
})
