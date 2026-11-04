// @vitest-environment jsdom
/** The web-search page as the Plugins page renders it: its two provider lists and their hint. */

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SettingsFormShell } from '@deepseek-ai/dsh-client-ui-primitives'
import { WebSearchCard, type WebSearchCardProps } from '../src/client/WebSearchCard.tsx'
import type { WebProviderChoice, WebSearchCardState } from '../src/client/web-search-card-controller.ts'
import { en, zh } from '../src/client/locales.ts'

afterEach(cleanup)

const t = (key: keyof typeof en) => en[key]

const settled: SettingsFormShell = { available: true, writable: true, dirty: false, invalid: false, saving: false, failed: false }

/** Two registered search providers, one without its key; the deployment names none. */
function searchChoice(value = ''): WebProviderChoice {
  return {
    value,
    overridden: value !== '',
    automatic: true,
    options: [{ id: 'exa', status: 'not-ready' }, { id: 'perplexity', status: 'ready' }],
  }
}

const fetchChoice: WebProviderChoice = {
  value: 'http', overridden: false, automatic: false, options: [{ id: 'http', status: 'ready' }],
}

function cardActions() {
  return { edit: vi.fn(), resetField: vi.fn(), setProvider: vi.fn(), save: vi.fn(), discard: vi.fn() }
}

function cardState(state: Partial<WebSearchCardState> = {}): WebSearchCardState {
  return {
    ...settled,
    searchProvider: searchChoice(),
    fetchProvider: fetchChoice,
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
    expect(screen.queryByLabelText(en.searchProvider)).toBeNull()
  })

  it('lists the registered providers, marks the ones that cannot run, and stages a choice', () => {
    const actions = renderWebSearch({
      searchProvider: searchChoice('exa'),
      fetchProvider: { ...fetchChoice, value: 'brave-fetch', options: [...fetchChoice.options, { id: 'brave-fetch', status: 'not-loaded' }] },
    })
    const search = screen.getByLabelText(en.searchProvider) as HTMLSelectElement
    expect(search.value).toBe('exa')
    expect([...search.options].map(option => option.textContent))
      .toEqual([en.providerAutomatic, `exa (${en.providerNotReady})`, 'perplexity'])
    const fetch = screen.getByLabelText(en.fetchProvider) as HTMLSelectElement
    expect([...fetch.options].map(option => option.textContent))
      .toEqual(['http', `brave-fetch (${en.providerNotLoaded})`])
    fireEvent.change(search, { target: { value: 'perplexity' } })
    fireEvent.change(fetch, { target: { value: 'http' } })
    expect(actions.setProvider.mock.calls).toEqual([['searchProvider', 'perplexity'], ['fetchProvider', 'http']])
    expect(actions.save).not.toHaveBeenCalled()
    expect(zh.searchProvider).toBe('搜索提供方')
  })

  it('offers the automatic choice while the deployment names no provider', () => {
    const actions = renderWebSearch({ searchProvider: searchChoice('perplexity') })
    const search = screen.getByLabelText(en.searchProvider) as HTMLSelectElement
    expect(search.value).toBe('perplexity')
    expect(search.options[0]?.textContent).toBe(en.providerAutomatic)
    fireEvent.change(search, { target: { value: '' } })
    expect(actions.setProvider.mock.calls).toEqual([['searchProvider', '']])
    // The deployment names a fetch provider, so its list offers no automatic choice.
    const fetchSelect = screen.getByLabelText(en.fetchProvider) as HTMLSelectElement
    expect(fetchSelect.options).toHaveLength(1)
  })

  it('shows the plain list hint without a link', () => {
    renderWebSearch()
    expect(screen.getByText(en.providersHint)).toBeTruthy()
    expect(screen.queryByRole('link')).toBeNull()
  })

  it('shows the unavailable line and no list while the Host does not serve web', () => {
    renderWebSearch({ available: false })
    expect(screen.getByText(en.unavailable)).toBeTruthy()
    expect(screen.queryByLabelText(en.searchProvider)).toBeNull()
  })

  it.each([{ writable: false }, { saving: true }])('disables the lists while they cannot be changed: %j', (state) => {
    renderWebSearch(state)
    expect(screen.getByLabelText(en.searchProvider)).toHaveProperty('disabled', true)
    expect(screen.getByLabelText(en.fetchProvider)).toHaveProperty('disabled', true)
  })

  it('saves a staged selection through the form', () => {
    const actions = renderWebSearch({ dirty: true, searchProvider: searchChoice('perplexity') })
    fireEvent.click(screen.getByRole('button', { name: en.save }))
    expect(actions.save).toHaveBeenCalledTimes(1)
  })
})
