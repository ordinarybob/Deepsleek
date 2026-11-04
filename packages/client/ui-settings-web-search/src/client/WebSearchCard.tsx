/**
 * The web-search settings page: the search and fetch provider lists, which
 * offer the providers the Host has registered, and the selected DeepSeek
 * API's endpoint, per-search limit, and key — which is written through the
 * credentials domain, never into the settings section, so the literal never
 * rides a response.
 */

import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import { SettingsForm, SettingsSecretField, SettingsValueField } from '@deepseek-ai/dsh-client-ui-primitives'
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
        onChange={(event) => { if (event.target.value !== '') props.onSelect(event.target.value) }}>
        {props.choice.value === '' ? <option value="">{t('providerAutomatic')}</option> : null}
        {props.choice.options.map((option) => {
          const status = STATUS_LABEL[option.status]
          return <option key={option.id} value={option.id}>{status === undefined ? option.id : `${option.id} (${t(status)})`}</option>
        })}
      </select>
    </div>
  )
}

/**
 * Render the web-search provider's one-liner or its settings form, as the Plugins page asks.
 * @param props - the view asked for, locale copy, the form snapshot, and its actions.
 * @returns the one-liner, or the form.
 */
export function WebSearchCard(props: WebSearchCardProps) {
  const { t } = props
  const state = props.useWebSearchCard(snapshot => snapshot)
  if (props.view === 'summary') return t('description')
  const disabled = !state.writable || state.saving
  const searchApi = state.section === 'api'
  const limitField = searchApi ? 'count' : 'maxUses'
  return (
    <SettingsForm labels={formLabels(t)} state={state} onSave={props.save} onDiscard={props.discard}>
      {state.providersAvailable && (
        <div className={styles.feature}>
          <ProviderSelect id="plugin-config-web-search-provider" label={t('searchProvider')} choice={state.searchProvider}
            disabled={disabled || state.providersBlocked} t={t} onSelect={(id) => { props.setProvider('searchProvider', id) }} />
          <ProviderSelect id="plugin-config-web-fetch-provider" label={t('fetchProvider')} choice={state.fetchProvider}
            disabled={disabled || state.providersBlocked} t={t} onSelect={(id) => { props.setProvider('fetchProvider', id) }} />
          <p className={styles.hint}>
            {t('providersHint')}
            <a className={styles.link} href={t('searchGuideUrl')} target="_blank" rel="noopener noreferrer">{t('searchGuide')}</a>
          </p>
        </div>
      )}
      {state.section === 'none'
        ? <p className={styles.hint}>{t('noProviderSettings')}</p>
        : (
          <>
            <SettingsSecretField
              id="plugin-config-web-search-key"
              label={t('apiKey')}
              hint={t('apiKeyHint')}
              // The credentials domain accepts a key even when the settings document
              // itself is read-only; they are separate stores with separate refusals.
              // Its own writability is what disables this control — a key sourced
              // from the process environment cannot be written from here.
              disabled={!state.apiKeyWritable}
              text={state.apiKey.text}
              configured={state.apiKeyConfigured}
              stateLabel={state.apiKeyConfigured ? t('apiKeySet') : t('apiKeyUnset')}
              onEdit={(text) => { props.edit('apiKey', text) }}
            />
            <SettingsValueField
              id="plugin-config-web-search-endpoint"
              label={t(searchApi ? 'searchApiBaseUrl' : 'baseUrl')}
              hint={t(searchApi ? 'searchApiBaseUrlHint' : 'baseUrlHint')}
              overriddenLabel={t('overridden')}
              resetLabel={t('reset')}
              invalidLabel={t('invalidNumber')}
              disabled={disabled}
              {...state.baseURL}
              onEdit={(text) => { props.edit('baseURL', text) }}
              onReset={() => { props.resetField('baseURL') }}
            />
            <SettingsValueField
              id={searchApi ? 'plugin-config-web-search-count' : 'plugin-config-web-search-max-uses'}
              label={t(limitField)}
              hint={t(searchApi ? 'countHint' : 'maxUsesHint')}
              overriddenLabel={t('overridden')}
              resetLabel={t('reset')}
              invalidLabel={t(searchApi ? 'invalidCount' : 'invalidNumber')}
              numeric
              disabled={disabled}
              {...state[limitField]}
              onEdit={(text) => { props.edit(limitField, text) }}
              onReset={() => { props.resetField(limitField) }}
            />
          </>
        )}
    </SettingsForm>
  )
}
