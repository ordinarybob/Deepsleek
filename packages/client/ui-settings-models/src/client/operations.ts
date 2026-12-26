/**
 * The Host reads and writes the Models cards perform, as callbacks built in the
 * plugin body. Cards receive these instead of a context: the outcomes name what
 * a card renders — a stored view, a stale revision, a refusal message — so the
 * failure codes and Remote namespaces stay in the apply world.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { deriveKeyRef } from './store.ts'
import type {
  LlmDiscoveredModel, LlmModelDiscoveryRequest,
  SettingsNamespaceView, SettingsPathOpView,
} from '@deepseek-ai/dsh-api-remotes/client'

/** What one namespace write answered. */
export type SettingsWriteOutcome =
  /** Committed; the view carries the stored user subtree and the new revision. */
  | { readonly kind: 'written'; readonly view: SettingsNamespaceView }
  /**
   * The stored revision moved after the card read it, so the draft is stale.
   * The message stays for callers that report the Host diagnostic as it is.
   */
  | { readonly kind: 'conflict'; readonly message: string }
  /** The gateway did not confirm whether the Host committed the change. */
  | { readonly kind: 'unconfirmed'; readonly message: string }
  /** The Host refused the mutation. */
  | { readonly kind: 'refused'; readonly message: string }

/** A fresh revision check and, when requested, the proposed credential's redacted binding. */
export type CredentialTarget =
  | { readonly kind: 'current'; readonly bound: boolean }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'refused'; readonly message: string }

/** What one endpoint interrogation answered. */
export type ModelDiscoveryOutcome =
  /** The candidates the provider disclosed, in its own order. */
  | { readonly kind: 'found'; readonly models: readonly LlmDiscoveredModel[] }
  /** The interrogation was refused, with the Host's own diagnostic. */
  | { readonly kind: 'refused'; readonly message: string }

/** The Host operations the Models page and its cards invoke. */
export interface ModelsOperations {
  /** Verify a credential write against the Host, including edits not yet pushed to this card. */
  checkCredentialTarget(ns: string, revision: number, ref?: string): Promise<CredentialTarget>
  /**
   * Store one credential literal under its reference.
   * @param ref - credential reference name.
   * @param value - the literal to store.
   * @returns the refusal message, or undefined once stored.
   */
  storeCredential(ref: string, value: string): Promise<string | undefined>
  /**
   * Remove one credential reference (idempotent).
   * @param ref - credential reference name.
   * @returns the refusal message, or undefined once removed.
   */
  removeCredential(ref: string): Promise<string | undefined>
  /**
   * Apply path operations to one settings namespace.
   * @param ns - settings namespace identity.
   * @param ops - ordered path operations against the stored section, as the
   * wire takes them (the Remote signature owns the array).
   * @param expectedRevision - revision the draft was opened at, or undefined to write unfenced.
   * @returns the write outcome the card renders from.
   */
  writeSettings(
    ns: string,
    ops: SettingsPathOpView[],
    expectedRevision: number | undefined,
  ): Promise<SettingsWriteOutcome>
  /**
   * Ask a provider endpoint what models it serves.
   * @param settingsNs - namespace whose adapter family answers.
   * @param request - endpoint facts as the form currently shows them.
   * @returns the candidates, or the refusal.
   */
  discoverModels(settingsNs: string, request: LlmModelDiscoveryRequest): Promise<ModelDiscoveryOutcome>
}

/**
 * Bind the page's Host operations to the plugin's own Remote namespaces.
 * @param ctx - the page plugin's context, which declares `remote:credentials`,
 * `remote:llm`, and `remote:settings` in its own `inject`.
 * @returns the callbacks the section and its cards are injected with.
 */
export function createModelsOperations(ctx: ClientContext): ModelsOperations {
  return {
    checkCredentialTarget: async (ns, revision, ref) => {
      const response = await ctx.remote.settings.describe()
      if (!response.ok) return { kind: 'refused', message: response.error.message }
      const { namespaces } = response.value
      if (namespaces.find(view => view.ns === ns)?.revision !== revision) return { kind: 'conflict' }
      if (ref === undefined) return { kind: 'current', bound: false }
      // A custom route must not adopt a reference already used by another
      // profile, even if that profile has no stored credential yet.
      const named = namespaces.some(({ ns: other, value }) => {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
        if (other !== ns && value['apiKeyEnv'] === ref) return true
        const profiles = value['providers']
        return typeof profiles === 'object' && profiles !== null && !Array.isArray(profiles) && Object.values(profiles).some(profile =>
          typeof profile === 'object' && profile !== null && !Array.isArray(profile) && profile['apiKeyEnv'] === ref)
      })
      if (named) return { kind: 'current', bound: true }
      const credential = await ctx.remote.credentials.describe([ref])
      if (!credential.ok) return { kind: 'refused', message: credential.error.message }
      return { kind: 'current', bound: credential.value[ref]?.configured !== false }
    },
    storeCredential: async (ref, value) => {
      const response = await ctx.remote.credentials.set(ref, value)
      return response.ok ? undefined : response.error.message
    },
    removeCredential: async (ref) => {
      const response = await ctx.remote.credentials.unset(ref)
      return response.ok ? undefined : response.error.message
    },
    writeSettings: async (ns, ops, expectedRevision) => {
      const response = await ctx.remote.settings.mutate(ns, ops, expectedRevision)
      if (response.ok) return { kind: 'written', view: response.value }
      const { code, message } = response.error
      if (code === 'settings/conflict') return { kind: 'conflict', message }
      if (code === 'settings/rejected') return { kind: 'refused', message }
      return { kind: 'unconfirmed', message }
    },
    discoverModels: async (settingsNs, request) => {
      const response = await ctx.remote.llm.discoverModels(settingsNs, request)
      return response.ok
        ? { kind: 'found', models: response.value }
        : { kind: 'refused', message: response.error.message }
    },
  }
}

/**
 * Check whether a credential uses a name managed by the Models page.
 * @param provider - Provider route that owns the credential.
 * @param ref - Credential reference stored on the profile.
 * @returns Whether the name is conventional for this route or a replacement allocated for it.
 */
export function managedCredential(provider: string, ref: string): boolean {
  const derived = deriveKeyRef(provider)
  const prefix = `DSH_${derived}_`
  return ref === derived || (ref.startsWith(prefix) && /^[A-F0-9]{32}$/.test(ref.slice(prefix.length)))
}

/**
 * Store a replacement under a fresh reference before publishing its endpoint.
 * Neither observers of the credential event nor readers of the old settings
 * can use the replacement for the old address. The prior key may be shared.
 * @param operations - Host writes for this card.
 * @param provider - route that owns the new reference.
 * @param key - replacement API key.
 * @param publish - one revision-fenced write naming the new endpoint and reference.
 * @returns the settings result, or a credential refusal.
 */
export async function writeWithFreshCredential(
  operations: ModelsOperations,
  provider: string,
  key: string,
  publish: (ref: string) => Promise<SettingsWriteOutcome>,
): Promise<SettingsWriteOutcome | { kind: 'credential'; message: string }> {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16))
  const suffix = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase()
  const ref = `DSH_${deriveKeyRef(provider)}_${suffix}`
  const stored = await operations.storeCredential(ref, key)
  if (stored !== undefined) return { kind: 'credential', message: stored }
  const result = await publish(ref)
  if (result.kind === 'written') return result
  // A transport interruption can hide a successful commit. Never delete a key
  // the live profile might already reference on an unconfirmed response.
  if (result.kind === 'unconfirmed') return { ...result, message: `${result.message} (${ref})` }
  const cleanup = await operations.removeCredential(ref)
  return cleanup === undefined ? result : { kind: 'credential', message: `${result.message}\n${ref}: ${cleanup}` }
}
