/** Pure first-run readiness projection over the shared Models join. */
import { describe, expect, it } from 'vitest'
import type { CredentialInfo } from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelsSettingsState, ProviderRow } from '../src/client/store.ts'
import { onboardingReadiness, providerUsable } from '../src/client/store.ts'

const missingCredential: CredentialInfo = { configured: false, writable: true }

function row(overrides: Partial<ProviderRow> = {}): ProviderRow {
  return {
    entry: {
      provider: 'deepseek-official',
      displayName: 'DeepSeek',
      settingsNs: 'llm-deepseek',
      settingsPath: [],
      active: true,
    },
    configured: true,
    removable: false,
    adapterNs: 'llm-deepseek',
    apiKeyEnv: 'DEEPSEEK_API_KEY',
    credential: missingCredential,
    ...overrides,
  }
}

/** A second provider the user configured themselves. */
function otherRow(overrides: Partial<ProviderRow> = {}): ProviderRow {
  return {
    entry: {
      provider: 'hfai',
      displayName: 'HFAI',
      settingsNs: 'llm-pi-ai',
      settingsPath: ['providers', 'hfai'],
      active: true,
    },
    configured: true,
    removable: true,
    adapterNs: 'llm-pi-ai',
    apiKeyEnv: 'HFAI_API_KEY',
    credential: { configured: true, source: 'file', writable: true },
    ...overrides,
  }
}

function state(overrides: Partial<ModelsSettingsState> = {}): ModelsSettingsState {
  return {
    status: 'ready',
    error: null,
    credentialError: null,
    writable: true,
    rows: [row()],
    namespaces: new Map([['llm-deepseek', {
      ns: 'llm-deepseek', value: {}, base: {}, user: {}, schema: {}, secrets: [],
      revision: 0, autoGenerate: true, applies: 'live',
    }]]),
    ...overrides,
  }
}

describe('providerUsable', () => {
  it('requires a registered route and a stored key for every named reference', () => {
    expect(providerUsable(otherRow())).toBe(true)
    expect(providerUsable(otherRow({ entry: { ...otherRow().entry, active: false } }))).toBe(false)
    expect(providerUsable(otherRow({ credential: missingCredential }))).toBe(false)
    expect(providerUsable(otherRow({ credential: undefined }))).toBe(false)
  })

  it('treats a reference-free registered route as provider-native authentication', () => {
    expect(providerUsable(otherRow({ apiKeyEnv: undefined, credential: undefined }))).toBe(true)
  })
})

describe('onboardingReadiness', () => {
  it('waits for the first join and skips onboarding without an editor', () => {
    expect(onboardingReadiness(state({ status: 'idle', rows: [] }))).toBe('loading')
    expect(onboardingReadiness(state({ status: 'loading', rows: [] }))).toBe('loading')
    expect(onboardingReadiness(state({ rows: [] }))).toBe('unavailable')
    expect(onboardingReadiness(state({ namespaces: new Map() }))).toBe('unavailable')
  })

  it('offers setup when a key or an endpoint is missing', () => {
    expect(onboardingReadiness(state())).toBe('configure')
    const route = row({
      entry: { ...row().entry, error: 'Set a base URL' },
      credential: { configured: true, source: 'file', writable: true },
    })
    expect(providerUsable(route)).toBe(false)
    expect(onboardingReadiness(state({ rows: [route] }))).toBe('configure')
  })

  it('offers configuration for third-party and custom providers alone', () => {
    const ns = state().namespaces.get('llm-deepseek')!
    const namespaces = new Map([['llm-pi-ai', { ...ns, ns: 'llm-pi-ai' }]])
    expect(onboardingReadiness(state({ namespaces, rows: [] }))).toBe('configure')
    expect(onboardingReadiness(state({ namespaces, rows: [otherRow({ credential: missingCredential })] }))).toBe('configure')
  })

  it('finishes when any provider can serve requests', () => {
    expect(onboardingReadiness(state({ rows: [row(), otherRow()] }))).toBe('provider-ready')
    expect(onboardingReadiness(state({ rows: [row({ credential: { configured: true, source: 'env', writable: false } })] }))).toBe('provider-ready')
  })

  it('skips automatic setup for failed reads and read-only settings', () => {
    expect(onboardingReadiness(state({ status: 'error', error: 'settings down' }))).toBe('unavailable')
    expect(onboardingReadiness(state({ credentialError: 'credentials service is absent' }))).toBe('unavailable')
    expect(onboardingReadiness(state({ writable: false }))).toBe('unavailable')
  })
})
