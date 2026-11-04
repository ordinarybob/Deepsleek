/**
 * The web-search page's staged form over the `web` namespace: the search and
 * fetch provider selection.
 *
 * The lists offer the providers the Host has registered, read from the `web`
 * Remote namespace. A configured provider the Host does not have is still
 * shown, marked, so a save never replaces it unseen. A selection equal to the
 * deployment's composed value clears the override instead of storing a copy.
 * When the deployment names no provider, the list also offers Automatic, which
 * clears the selection so the Host picks the one usable provider.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: pulls the ctx.remote merge into this program, with the provider vocabulary.
import type { WebProviderInfo } from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  SettingsFormModel, settingsTextField,
  type SettingsFormActions, type SettingsFormShell, type SettingsFormScope,
} from '@deepseek-ai/dsh-client-ui-primitives'

/**
 * Namespace of the web service's provider selection. Spelled here rather than
 * imported: a client package must not depend on a Host package.
 */
export const WEB_NS = 'web'

/** A selection field of the `web` namespace. */
export type WebProviderField = 'searchProvider' | 'fetchProvider'

/** The web service's provider selection. */
export interface WebProviderSelection {
  /** Search provider id. */
  searchProvider?: string
  /** Fetch provider id. */
  fetchProvider?: string
}

/**
 * One choice of a provider list. `ready`: registered and able to run.
 * `not-ready`: registered, but it cannot run now (for example, it has no key).
 * `not-loaded`: configured, but the Host has not registered it.
 * `unknown`: configured, and the Host's list could not be read.
 */
export interface WebProviderOption {
  /** Provider id, the value the selection stores. */
  id: string
  /** What the Host reports about it. */
  status: 'ready' | 'not-ready' | 'not-loaded' | 'unknown'
}

/** One provider list as the page renders it. */
export interface WebProviderChoice {
  /** Staged provider id; blank when no layer names one (the Host then picks the one usable provider). */
  value: string
  /** True when saving would leave a user-layer selection. */
  overridden: boolean
  /** True when the deployment names no provider, so the list offers Automatic (a blank value). */
  automatic: boolean
  /** The registered providers, then the staged one if the Host has not registered it. */
  options: WebProviderOption[]
}

/** The registered providers, by capability. */
interface ProviderLists {
  search: readonly WebProviderInfo[]
  fetch: readonly WebProviderInfo[]
}

/** What the web-search page renders. */
export interface WebSearchCardState extends SettingsFormShell {
  /** The search provider list. */
  searchProvider: WebProviderChoice
  /** The fetch provider list. */
  fetchProvider: WebProviderChoice
}

/** The registration-side face the web-search page's slot entry injects. */
export interface WebSearchCardFace extends SettingsFormActions {
  hooks: {
    /** Page snapshot bound by the renderer as useWebSearchCard. */
    webSearchCard: SnapshotStore<WebSearchCardState>
  }
  /** Stage one provider selection. */
  setProvider: (field: WebProviderField, id: string) => void
}

/** Settings scope for the namespace the page edits. */
export interface WebSearchCardScopes {
  /** The web service's provider selection. */
  web: SettingsFormScope<WebProviderSelection>
}

/** Bridges the `web` settings scope and the Host's provider list onto the page. */
export class WebSearchCardController {
  private readonly selection: SettingsFormModel<WebProviderSelection>
  private readonly store: SnapshotStore<WebSearchCardState>
  private readonly unsubscribe: (() => void)[]
  private providers: ProviderLists | undefined
  private providerReads = 0
  private disposed = false

  /**
   * @param scopes - the bound settings scope for the `web` namespace.
   * @param ctx - the page plugin's context, whose `remote.web` namespace lists
   * the registered providers.
   */
  constructor(
    private readonly scopes: WebSearchCardScopes,
    private readonly ctx: ClientContext,
  ) {
    this.selection = new SettingsFormModel(scopes.web, [
      settingsTextField('searchProvider'), settingsTextField('fetchProvider'),
    ])
    this.store = createSnapshotStore(this.projection())
    this.unsubscribe = [
      this.selection.bind(() => this.selection.shell()).subscribe(() => { this.store.set(this.projection()) }),
      // A saved selection can make a provider usable or not; read the list again.
      scopes.web.subscribe(() => { void this.readProviders() }),
    ]
    void this.readProviders()
  }

  private projection(): WebSearchCardState {
    return {
      ...this.selection.shell(),
      searchProvider: this.choice('searchProvider', this.providers?.search),
      fetchProvider: this.choice('fetchProvider', this.providers?.fetch),
    }
  }

  /**
   * One provider list: the registered providers, then the staged one when the
   * Host has not registered it.
   * @param field - the selection field.
   * @param registered - the Host's providers for it; undefined when unread.
   * @returns the list the page renders.
   */
  private choice(field: WebProviderField, registered: readonly WebProviderInfo[] | undefined): WebProviderChoice {
    const staged = this.selection.field(field)
    const base = this.scopes.web.getSnapshot().base as WebProviderSelection | undefined
    const options: WebProviderOption[] = (registered ?? []).map(provider => ({
      id: provider.id, status: provider.available ? 'ready' : 'not-ready',
    }))
    if (staged.text !== '' && !options.some(option => option.id === staged.text)) {
      options.push({ id: staged.text, status: registered === undefined ? 'unknown' : 'not-loaded' })
    }
    return { value: staged.text, overridden: staged.overridden, automatic: (base?.[field] ?? '') === '', options }
  }

  /**
   * Ask the Host which providers it has registered. Two reads can settle out
   * of order; only the latest one is published.
   */
  private async readProviders(): Promise<void> {
    const read = ++this.providerReads
    let lists: ProviderLists | undefined
    try {
      const response = await this.ctx.remote.web.providers()
      lists = response.ok ? response.value : undefined
    } catch {
      // A Host without the `web` namespace: the lists show the configured ids only.
      lists = undefined
    }
    if (this.disposed || read !== this.providerReads) return
    this.providers = lists
    this.store.set(this.projection())
  }

  /**
   * Build the face the page's slot registration injects. Opening the page
   * reads the provider list again, so a provider plugin loaded since shows up.
   * @returns the page's snapshot and its form actions.
   */
  inject(): WebSearchCardFace {
    void this.readProviders()
    return {
      hooks: { webSearchCard: this.store },
      edit: (field, text) => { this.selection.actions().edit(field, text) },
      resetField: (field) => { this.selection.actions().resetField(field) },
      setProvider: (field, id) => { this.select(field, id) },
      save: () => { void this.save() },
      discard: () => { this.selection.actions().discard() },
    }
  }

  /**
   * Stage one provider selection. A target equal to the deployment's value
   * clears the override so the deployment default keeps applying; a blank id
   * (Automatic) does so when the deployment names no provider.
   * @param field - the selection field.
   * @param id - the provider id, or blank for Automatic.
   */
  private select(field: WebProviderField, id: string): void {
    const base = this.scopes.web.getSnapshot().base as WebProviderSelection | undefined
    const actions = this.selection.actions()
    if ((base?.[field] ?? '') === id) actions.resetField(field)
    else actions.edit(field, id)
  }

  /**
   * Save the staged selection.
   * @returns settlement after the write.
   */
  private async save(): Promise<void> {
    const state = this.selection.shell()
    if (!state.available || !state.dirty || state.invalid || state.saving) return
    await this.selection.save()
  }

  /** Release configuration subscriptions. */
  dispose(): void {
    this.disposed = true
    for (const off of this.unsubscribe) off()
    this.selection.dispose()
  }
}
