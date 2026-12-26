/** Provider selection over the web settings scope and the Host's live registry. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: pulls the ctx.remote merge into this program.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { WebProviderInfo, WebProviderList as ProviderList } from '@deepseek-ai/dsh-web/types'
import type { SnapshotStore } from '@deepseek-ai/dsh-client-store'
import {
  SettingsFormModel, settingsTextField,
  type SettingsFormActions, type SettingsFormShell, type SettingsFormScope,
} from '@deepseek-ai/dsh-client-ui-primitives/client'

/** Host settings namespace containing the two independent provider ids. */
export const WEB_NS = 'web'

/** The web service's provider selection. */
export interface WebProviderSelection {
  /** Search provider id. */
  searchProvider?: string
  /** Fetch provider id. */
  fetchProvider?: string
}

/** One menu entry, including an unregistered selection preserved for repair. */
export interface WebProviderOption extends WebProviderInfo {
  /** True only after a successful read excluded the selected provider. */
  missing: boolean
}

/** One provider menu. */
export interface WebProviderSectionState {
  /** Id of the selected provider, or the empty string when the selection names none. */
  selected: string
  /** Menu entries: the registered providers, plus a selected id that is not registered. */
  options: readonly WebProviderOption[]
  /** Whether the menu offers automatic selection, because the deployment composes no provider for this capability. */
  auto: boolean
  /** The Host returned an empty registry for this capability. */
  empty: boolean
}

/** What the web search and fetch page renders. */
export interface WebSearchCardState extends SettingsFormShell {
  /**
   * Whether the latest provider list read failed. The menus keep the last list
   * read, or before any list arrives only the selected ids, so they may be
   * incomplete.
   */
  providersFailed: boolean
  /** Both menus share the same pending provider read. */
  providersRetrying: boolean
  /** The Search section. */
  search: WebProviderSectionState
  /** The Fetch section. */
  fetch: WebProviderSectionState
}

/** The registration-side face the page's slot entry injects. */
export interface WebSearchCardFace extends Pick<SettingsFormActions, 'save' | 'discard'> {
  hooks: {
    /** Page snapshot bound by the renderer as useWebSearchCard. */
    webSearchCard: SnapshotStore<WebSearchCardState>
  }
  /** Stage one provider selection; the empty id stages automatic selection. */
  selectProvider: (field: keyof WebProviderSelection, id: string) => void
  /** Re-read the registered providers after a failed read. */
  retryProviders: () => void
  /** Resolve a provider description to the active language. */
  resolveText: (text: NonNullable<WebProviderOption['description']>) => string
}

/** Project the live provider lists and staged web settings into the Plugins page. */
export class WebSearchCardController {
  private readonly selection: SettingsFormModel<WebProviderSelection>
  private readonly store: SnapshotStore<WebSearchCardState>
  private readonly unsubscribe: () => void
  private providers: ProviderList | undefined
  private providersFailed = false
  private providersRetrying = false
  private providerReadSequence = 0
  private disposed = false

  /**
   * @param scope - the Host web settings scope.
   * @param ctx - the page plugin's context, for the registry and localized descriptions.
   */
  constructor(
    private readonly scope: SettingsFormScope<WebProviderSelection>,
    private readonly ctx: ClientContext,
  ) {
    this.selection = new SettingsFormModel(scope, [
      settingsTextField('searchProvider'), settingsTextField('fetchProvider'),
    ])
    this.store = this.selection.bind(() => this.projection())
    let served = this.store.getSnapshot().available
    this.unsubscribe = this.store.subscribe(() => {
      const available = this.store.getSnapshot().available
      if (available && !served) this.refreshProviders()
      served = available
    })
    this.refreshProviders()
  }

  /** Preserve registration order, including an unresolved id until the first successful read. */
  private section(capability: keyof ProviderList): WebProviderSectionState {
    const field = capability === 'search' ? 'searchProvider' : 'fetchProvider'
    const selected = this.selection.field(field).text
    const registered = this.providers?.[capability]
    const options = registered?.map(info => ({ ...info, missing: false })) ?? []
    if (selected !== '' && !options.some(option => option.id === selected)) {
      options.push({ id: selected, missing: registered !== undefined })
    }
    return {
      selected, options,
      auto: this.composed(field) === undefined,
      empty: registered?.length === 0,
    }
  }

  /** Read the provider underneath any local override. */
  private composed(field: keyof WebProviderSelection): string | undefined {
    const base = this.scope.getSnapshot().base as WebProviderSelection | undefined
    return base?.[field]
  }

  private projection(): WebSearchCardState {
    return {
      ...this.selection.shell(),
      providersFailed: this.providersFailed,
      providersRetrying: this.providersRetrying,
      search: this.section('search'),
      fetch: this.section('fetch'),
    }
  }

  /**
   * Re-read the registered providers. Only the latest read publishes; a failed
   * read keeps the previous list and marks the page's provider list as failed
   * until a later read succeeds.
   */
  refreshProviders(): void {
    void this.readProviders()
  }

  private async readProviders(): Promise<void> {
    if (this.disposed) return
    const sequence = ++this.providerReadSequence
    if (this.providersFailed && !this.providersRetrying) {
      this.providersRetrying = true
      this.store.set(this.projection())
    }
    const response = await this.ctx.remote.web.listProviders()
    // oxlint-disable-next-line typescript/no-unnecessary-condition -- dispose() can run during the await.
    if (this.disposed || sequence !== this.providerReadSequence) return
    if (response.ok) this.providers = response.value
    this.providersRetrying = false
    this.providersFailed = !response.ok
    this.store.set(this.projection())
  }

  /**
   * Bind the provider menus to a single revision-fenced settings form.
   * @returns the injected page state and actions.
   */
  inject(): WebSearchCardFace {
    const { resetField, edit, save, discard } = this.selection.actions()
    return {
      hooks: { webSearchCard: this.store },
      selectProvider: (field, id) => {
        // Clearing an override restores the deployment default, including automatic selection.
        if (id === '' || this.composed(field) === id) resetField(field)
        else edit(field, id)
      },
      retryProviders: () => { this.refreshProviders() },
      resolveText: text => this.ctx.locale.resolveText(text),
      save,
      discard,
    }
  }

  /** Release subscriptions and ignore late replies. */
  dispose(): void {
    this.disposed = true
    this.unsubscribe()
    this.selection.dispose()
  }
}
