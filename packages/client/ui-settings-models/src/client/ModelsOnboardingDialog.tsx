/** First-run prompt backed by the same provider and credential state as Models. */
import { useCallback, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { ObservableSnapshot, SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { ModelsSettingsState, ModelsSettingsStore } from './store.ts'
import { onboardingReadiness } from './store.ts'
import type { en } from './locales.ts'
import { OnboardingModal } from './OnboardingModal.tsx'
import styles from './ModelsOnboardingDialog.module.css'

/** Registration-side dependencies of {@link ModelsOnboardingDialog}. */
export interface ModelsOnboardingInjected {
  hooks: {
    /** Shared Models-page join state, bound by the slot renderer. */
    models: SnapshotStore<ModelsSettingsState>
    /**
     * Whether first-run setup should show automatically; the step reads it once when it mounts, so a later change
     * never withdraws a step that already took its turn. Explicit requests remain available.
     */
    automatic: ObservableSnapshot<boolean>
  }
  /** Shared Models-page join controller. */
  controller: ModelsSettingsStore
  /** Feature copy. */
  t: (key: keyof typeof en) => string
}

/** Slot owner props plus the feature's injected dependencies. */
export type ModelsOnboardingDialogProps =
  PropsRuntime<'settings.onboarding'> & InjectFace<ModelsOnboardingInjected>

/**
 * Offer the full Models editor so any installed provider or custom endpoint
 * can be configured through the same flow as later settings edits.
 * @param props - settings coordinator actions and Models feature dependencies.
 * @returns the onboarding modal when setup is needed or explicitly requested.
 */
export function ModelsOnboardingDialog(props: ModelsOnboardingDialogProps): ReactNode {
  const { complete, openSection, controller, useModels, useAutomatic, t, explicit = false } = props
  const [automatic] = useState(useAutomatic(value => value))
  const state = useModels(snapshot => snapshot)
  const readiness = onboardingReadiness(state)
  const enabled = automatic || explicit
  const skip = !enabled || readiness === 'unavailable' || (!explicit && readiness === 'provider-ready')

  useEffect(() => {
    if (enabled && state.status === 'idle') void controller.load()
  }, [controller, state.status, enabled])

  useEffect(() => {
    if (skip) complete()
  }, [complete, skip])

  const openModels = useCallback(() => {
    complete()
    openSection('models')
  }, [complete, openSection])

  if (skip || readiness === 'loading') return null

  return (
    <OnboardingModal title={t('onboardingTitle')} focusTitle>
      <p className={styles.description}>{t('onboardingDescription')}</p>
      <div className={styles.actions}>
        <Button variant="outline" onClick={complete}>{t('onboardingLater')}</Button>
        <Button variant="primary" onClick={openModels}>{t('onboardingOpen')}</Button>
      </div>
    </OnboardingModal>
  )
}
