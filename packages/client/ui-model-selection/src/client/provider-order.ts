/** Display names and selectable model metadata shared by chat and settings. */
import type { ModelProviderGroup } from '@deepseek-ai/dsh-api-settings-controller/types'

function priority(id: string): number {
  return id === 'deepseek-official' ? 0 : 1
}

/**
 * Group models for a picker without dropping provider-advertised effort choices.
 * @param groups - Host catalog with each model's advertised reasoning levels.
 * @returns Official API-key models first, retaining other providers' order and each model's effort order.
 */
export function pickerGroups(groups: readonly ModelProviderGroup[]): ModelProviderGroup[] {
  return groups.toSorted((a, b) => priority(a.id) - priority(b.id))
}
