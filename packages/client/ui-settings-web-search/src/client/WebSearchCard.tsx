/**
 * The web-search settings page: the search and fetch provider lists, which
 * offer the providers the Host has registered.
 */

import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import { SettingsForm } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { formLabels, type WebSearchSettingsLocaleKey } from './locales.ts'
import styles from './WebSearchCard.module.css'
import type { WebProviderChoice, WebProviderOption, WebSearchCardFace } from './web-search-card-controller.ts'

/** Props the renderer binds for the web-search page. */
export type WebSearchCardProps =
  PropsRuntime<'plugins.item'>
  & PropsLocale<'settings.webSearch'>
  & InjectFace<WebSearchCardFace>

/** Locale key that marks a provider the Host cannot run or has not loaded. */
const STATUS_LABEL: Partial<Record<WebProviderOption['status'], WebSearchSettingsLocaleKey>> = {
  'not-ready': 'providerNotReady',
  'not-loaded': 'providerNotLoaded',
}

/**
 * One provider list.
 * @param props - its id, copy, staged choice, and the selection action.
 * @returns the labelled select.
 */
function ProviderSelect(props: {
  id: string
  label: string
  choice: WebProviderChoice
  disabled: boolean
  t: (key: WebSearchSettingsLocaleKey) => string
  onSelect: (id: string) => void
}) {
  const { t } = props
  return (
    <div className={styles.selectRow}>
      <label htmlFor={props.id}>{props.label}</label>
      <select id={props.id} className={styles.select} value={props.choice.value} disabled={props.disabled}
        onChange={(event) => { props.onSelect(event.target.value) }}>
        {props.choice.automatic || props.choice.value === '' ? <option value="">{t('providerAutomatic')}</option> : null}
        {props.choice.options.map((option) => {
          const status = STATUS_LABEL[option.status]
          return <option key={option.id} value={option.id}>{status === undefined ? option.id : `${option.id} (${t(status)})`}</option>
        })}
      </select>
    </div>
  )
}

/**
 * Render the web-search page's one-liner or its settings form, as the Plugins page asks.
 * @param props - the view asked for, locale copy, the form snapshot, and its actions.
 * @returns the one-liner, or the form.
 */
export function WebSearchCard(props: WebSearchCardProps) {
  const { t } = props
  const state = props.useWebSearchCard(snapshot => snapshot)
  if (props.view === 'summary') return t('description')
  const disabled = !state.writable || state.saving
  return (
    <SettingsForm labels={formLabels(t)} state={state} onSave={props.save} onDiscard={props.discard}>
      <div className={styles.feature}>
        <ProviderSelect id="plugin-config-web-search-provider" label={t('searchProvider')} choice={state.searchProvider}
          disabled={disabled} t={t} onSelect={(id) => { props.setProvider('searchProvider', id) }} />
        <ProviderSelect id="plugin-config-web-fetch-provider" label={t('fetchProvider')} choice={state.fetchProvider}
          disabled={disabled} t={t} onSelect={(id) => { props.setProvider('fetchProvider', id) }} />
        <p className={styles.hint}>{t('providersHint')}</p>
      </div>
    </SettingsForm>
  )
}
