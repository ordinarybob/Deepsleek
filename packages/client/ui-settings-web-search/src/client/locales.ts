/** Locale bundles for the web-search provider's settings page. */

import type { SettingsFormLabels } from '@deepseek-ai/dsh-client-ui-primitives'

/** Locale keys the page renders. */
export type WebSearchSettingsLocaleKey =
  | 'title' | 'description' | 'searchProvider' | 'fetchProvider' | 'providersHint'
  | 'providerAutomatic' | 'providerNotReady' | 'providerNotLoaded'
  | 'readOnly' | 'unavailable' | 'save' | 'saving' | 'saveFailed'

/** English copy. */
export const en: Record<WebSearchSettingsLocaleKey, string> = {
  title: 'Web search',
  description: 'Choose the web search and fetch providers.',
  searchProvider: 'Search provider',
  fetchProvider: 'Fetch provider',
  providersHint: 'The lists show the providers this harness has loaded. A provider marked "cannot run now" usually lacks its key.',
  providerAutomatic: 'Automatic: the one provider that can run',
  providerNotReady: 'cannot run now, for example no key',
  providerNotLoaded: 'not loaded',
  readOnly: 'This deployment stores settings read-only.',
  unavailable: 'This plugin is not loaded, so it cannot be configured right now.',
  save: 'Save',
  saving: 'Saving…',
  saveFailed: 'The deployment did not accept these values; they were left for you to correct.',
}

/** Simplified Chinese copy. */
export const zh: Record<WebSearchSettingsLocaleKey, string> = {
  title: '网页搜索',
  description: '选择网页搜索与抓取提供方。',
  searchProvider: '搜索提供方',
  fetchProvider: '抓取提供方',
  providersHint: '列表显示本程序已加载的提供方。标记为“当前无法运行”的提供方通常缺少密钥。',
  providerAutomatic: '自动：唯一可运行的提供方',
  providerNotReady: '当前无法运行，例如缺少密钥',
  providerNotLoaded: '未加载',
  readOnly: '本部署的设置为只读。',
  unavailable: '该插件当前未加载，暂时无法配置。',
  save: '保存',
  saving: '保存中…',
  saveFailed: '本部署没有接受这些值，已保留供你修改。',
}

/**
 * The form frame's copy, read from this page's dictionary.
 * @param t - the page's locale reader.
 * @returns the labels the shared settings form renders.
 */
export function formLabels(t: (key: WebSearchSettingsLocaleKey) => string): SettingsFormLabels {
  return { unavailable: t('unavailable'), readOnly: t('readOnly'), saveFailed: t('saveFailed'), save: t('save'), saving: t('saving') }
}
