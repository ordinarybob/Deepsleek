/** Shared modal for voice activation and unavailable recognition. */
import { Button, Modal } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { VoiceGuidance } from './guidance.ts'
import type { NS } from './locales.ts'

type VoiceSetupDialogProps = PropsLocale<typeof NS>
  & Pick<PropsRuntime<'plugins.bundle.activation'>, 'onDismiss'>
  & {
    open: boolean
    kind: VoiceGuidance
    /** Open the plugin details; the details button is absent while it is undefined. */
    onOpenDetails: PropsRuntime<'plugins.bundle.activation'>['onOpenDetails'] | undefined
    /** Switch the saved preference to local recognition; absent without a local provider. */
    onUseLocal?: (() => void) | undefined
  }

const TITLE = { install: 'setupPrompt.title', credentials: 'setupPrompt.unavailableTitle', unavailable: 'setupPrompt.unavailableTitle' } as const
const BODY = { install: 'setupPrompt.body', credentials: 'unavailable.sign-in-required', unavailable: 'setupPrompt.unavailableBody' } as const

/**
 * Guide activation or microphone clicks to the plugin details or local recognition.
 * @param props - visibility, guidance kind and navigation callbacks.
 * @returns a dismissible prompt that never starts preparation or recording.
 */
export function VoiceSetupDialog({ open, kind, onDismiss, onOpenDetails, onUseLocal, t }: VoiceSetupDialogProps) {
  return <Modal open={open} title={t(TITLE[kind])} closeLabel={t('cancel')} onClose={onDismiss} description={t(BODY[kind])}
    footer={<>
      {kind === 'credentials' && onUseLocal !== undefined
        ? <Button variant="ghost" onClick={onUseLocal}>{t('useLocal')}</Button>
        : <Button variant="ghost" onClick={onDismiss}>{t('setupPrompt.later')}</Button>}
      {onOpenDetails !== undefined && <Button variant="primary" data-modal-autofocus onClick={onOpenDetails}>
        {t(kind === 'install' ? 'setupPrompt.open' : 'setupPrompt.details')}
      </Button>}
    </>} />
}
