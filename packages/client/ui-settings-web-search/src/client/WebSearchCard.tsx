/** Separate menus for the search and fetch providers registered by the Host. */

import { useCallback, useRef, useState } from 'react'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import {
  Button, IconChevronDownOutlineRegular, Menu, SettingsForm,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { formLabels } from './locales.ts'
import styles from './WebSearchCard.module.css'
import type {
  WebProviderOption, WebProviderSelection, WebSearchCardFace, WebSearchCardState,
} from './web-search-card-controller.ts'

/** Props the renderer binds for the web search and fetch page. */
export type WebSearchCardProps =
  PropsRuntime<'plugins.item'>
  & PropsLocale<'settings.webSearch'>
  & InjectFace<WebSearchCardFace>

type T = WebSearchCardProps['t']

/**
 * The menu label of one provider.
 * @param t - the page's locale reader.
 * @param option - the provider entry.
 * @param field - the capability being configured.
 * @returns its localized display name, marked when missing from the registry.
 */
function providerLabel(t: T, option: WebProviderOption, field: keyof WebProviderSelection): string {
  const name = option.title ?? (field === 'fetchProvider' && option.id === 'http' ? t('providerLocal') : option.id)
  return option.missing ? t('providerMissing', { id: name }) : name
}

/**
 * Render the page's one-liner or its settings form, as the Plugins page asks.
 * @param props - the view asked for, locale copy, the form snapshot, and its actions.
 * @returns the one-liner, or the form.
 */
export function WebSearchCard(props: WebSearchCardProps) {
  const { t, selectProvider, retryProviders, resolveText } = props
  const state = props.useWebSearchCard(snapshot => snapshot)
  if (props.view === 'summary') return t('description')
  const disabled = !state.writable || state.saving
  return (
    <SettingsForm labels={formLabels(t)} state={state} onSave={props.save} onDiscard={props.discard}>
      <section className={styles.section} aria-labelledby="plugin-config-web-search-section">
        <h4 id="plugin-config-web-search-section" className={styles.sectionTitle}>{t('searchSection')}</h4>
        <ProviderSelect id="plugin-config-web-search-provider" labelledBy="plugin-config-web-search-section" t={t}
          section={state.search} disabled={disabled} field="searchProvider" onSelect={selectProvider}
          providersFailed={state.providersFailed} onRetry={retryProviders} resolveText={resolveText} />
      </section>
      <section className={styles.section} aria-labelledby="plugin-config-web-fetch-section">
        <h4 id="plugin-config-web-fetch-section" className={styles.sectionTitle}>{t('fetchSection')}</h4>
        <ProviderSelect id="plugin-config-web-fetch-provider" labelledBy="plugin-config-web-fetch-section" t={t}
          section={state.fetch} disabled={disabled} field="fetchProvider" onSelect={selectProvider}
          providersFailed={state.providersFailed} onRetry={retryProviders} resolveText={resolveText} />
      </section>
    </SettingsForm>
  )
}

/** Menu id of the automatic-selection entry, matching a selection that names no provider. */
const AUTO_ID = ''

/**
 * A menu button that shows its current value and opens a list of choices.
 * Its accessible name is the element `labelledBy` names followed by the current
 * value, so the label does not replace the value.
 * @param props - the control id, the id of the element naming it, the entries, the current entry and its
 * label, the lock state, and the selection callback.
 * @returns the anchored menu.
 */
function Dropdown(props: {
  id: string
  /** Id of the element whose text names the menu. */
  labelledBy: string
  items: readonly { id: string; label: string }[]
  selectedId: string
  /** The label the button shows for the current value. */
  valueLabel: string
  disabled: boolean
  /** Called with a newly chosen entry; choosing the current one calls nothing. */
  onSelect: (id: string) => void
}) {
  const [open, setOpen] = useState(false)
  const { onSelect, selectedId } = props
  const trigger = useRef<HTMLButtonElement>(null)
  // A disabled menu stays closed even if it was open when the lock arrived.
  const shown = open && !props.disabled
  const valueId = `${props.id}-value`
  const closeMenu = useCallback(() => { setOpen(false) }, [])
  const selectEntry = useCallback((id: string) => {
    trigger.current?.focus({ preventScroll: true })
    setOpen(false)
    if (id !== selectedId) onSelect(id)
  }, [onSelect, selectedId])
  const anchor = (
    <button ref={trigger} id={props.id} type="button" className={styles.selector}
      aria-haspopup="menu" aria-expanded={shown} aria-labelledby={`${props.labelledBy} ${valueId}`} disabled={props.disabled}
      onClick={() => { setOpen(value => !value) }}>
      <span id={valueId} className={styles.selectorLabel}>{props.valueLabel}</span>
      <IconChevronDownOutlineRegular className={styles.chevron} />
    </button>
  )
  return (
    <Menu
      open={shown}
      onClose={closeMenu}
      items={props.items}
      selectedId={props.selectedId}
      onSelect={selectEntry}
      portal
      autoFocus
      minWidthFromAnchor
      anchor={anchor}
    />
  )
}

/**
 * A notice that a list could not be read, with a retry.
 * @param props - the notice copy, the retry label, and the retry callback.
 * @returns the status line.
 */
function ReadFailure(props: { message: string; retry: string; onRetry: () => void }) {
  return (
    <div className={styles.notice} role="status">
      <span>{props.message}</span>
      <Button variant="outline" size="sm" onClick={props.onRetry}>{props.retry}</Button>
    </div>
  )
}

/**
 * One capability's menu, with the provider's localized description and a retry on failure.
 * @param props - the control id, the id of the section title naming it, the section state, the selection callback, and the list read state.
 * @returns the labelled menu.
 */
function ProviderSelect(props: {
  id: string
  /** Id of the section title, which names the menu. */
  labelledBy: string
  t: T
  section: WebSearchCardState['search' | 'fetch']
  disabled: boolean
  field: keyof WebProviderSelection
  onSelect: WebSearchCardFace['selectProvider']
  resolveText: WebSearchCardFace['resolveText']
  /** Whether the latest provider list read failed. */
  providersFailed: boolean
  onRetry: WebSearchCardFace['retryProviders']
}) {
  const { t, section, field, onSelect } = props
  const current = section.options.find(option => option.id === section.selected)
  const description = current?.description === undefined ? undefined : props.resolveText(current.description)
  const selectionHint = current === undefined ? t('autoHint') : description
  const hint = section.empty && !props.providersFailed ? t('noProviders') : selectionHint
  const items = [
    ...section.auto ? [{ id: AUTO_ID, label: t('providerAuto') }] : [],
    ...section.options.map(option => ({ id: option.id, label: providerLabel(t, option, field) })),
  ]
  const selectProvider = useCallback((id: string) => {
    onSelect(field, id)
  }, [field, onSelect])
  return (
    <div className={styles.field}>
      <Dropdown id={props.id} labelledBy={props.labelledBy} items={items} selectedId={section.selected}
        valueLabel={current === undefined ? t('providerAuto') : providerLabel(t, current, field)}
        disabled={props.disabled || items.length < 2} onSelect={selectProvider} />
      {hint && <p className={styles.hint}>{hint}</p>}
      {props.providersFailed && <ReadFailure message={t('providersFailed')} retry={t('retry')} onRetry={props.onRetry} />}
    </div>
  )
}
