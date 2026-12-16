/** Voice preference, sample playback and the availability of the configured speech provider. */
import { useCallback, useEffect, useId, useState } from 'react'
import { IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { HostObservable, InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ReadAloudStatus } from '@deepseek-ai/dsh-read-aloud/types'
import type { NS } from './locales.ts'
import { ReadControl } from './ReadControl.tsx'
import type { ReaderState, ReadingNotice, SampleTarget } from './reader.ts'
import css from './ReadAloud.module.css'

/** Entry-injected availability, audition state, and the verbs of the section. */
export interface ReadAloudSettingsInjected {
  hooks: {
    readAloudStatus: HostObservable<ReadAloudStatus>
    reader: HostObservable<ReaderState>
  }
  /**
   * Save the voice that later readings use.
   * @param voice - one of the voices the status lists.
   * @returns after the Host saved it; rejects when the Host refuses it or cannot be reached.
   */
  configure: (voice: string) => Promise<void>
  /**
   * Start the audition of one voice, or stop it while it loads or plays.
   * @param sample - voice, sentence language, and audio rate.
   */
  toggleSample: (sample: SampleTarget) => void
  /** Stop the audition in progress. */
  stopSample: () => void
  /**
   * Retire the audition failure the toast finished showing.
   * @param seq - sequence of that failure.
   */
  dismissSampleNotice: (seq: number) => void
}

/** Props of the bundle details section. */
export type ReadAloudSettingsProps = InjectFace<ReadAloudSettingsInjected> & PropsLocale<typeof NS>

/** Audition failures that a sign-in, another API key, or a restored balance resolves; any other is a service failure. */
const CREDENTIAL: ReadonlySet<ReadingNotice> = new Set<ReadingNotice>(['sign-in-required', 'api-key-invalid', 'quota-exceeded'])
/** A failure names what to check, so it stays longer than the default three seconds. */
const HOLD_MS = 6000

/** The toast of one audition failure, retiring it once it has been shown. */
function SampleNoticeToast({ notice, t, dismiss }: {
  readonly notice: NonNullable<ReaderState['sampleNotice']>
  readonly t: ReadAloudSettingsProps['t']
  readonly dismiss: (seq: number) => void
}) {
  const { seq } = notice
  const done = useCallback((): void => { dismiss(seq) }, [dismiss, seq])
  return (
    <Toast
      text={t(CREDENTIAL.has(notice.kind) ? 'sample.credential' : 'sample.unavailable')}
      icon={<IconWarningOutlineRegular />}
      holdMs={HOLD_MS}
      onDone={done}
    />
  )
}

/**
 * Render the read-aloud section of the bundle's details.
 * @param props - the injected state hooks and verbs, and the translator.
 * @returns the voice preference while the Host reports voices, the availability line while the control is hidden, then
 * a description of the text sent to the provider.
 */
export function ReadAloudSettings(props: ReadAloudSettingsProps) {
  const { useReadAloudStatus, useReader, configure, toggleSample, stopSample, dismissSampleNotice, t } = props
  const state = useReadAloudStatus(status => status.state)
  const synthesis = useReadAloudStatus(status => status.synthesis)
  const phase = useReader(reader => reader.sample?.phase)
  const notice = useReader(reader => reader.sampleNotice)
  const [saving, setSaving] = useState(false)
  const [unsaved, setUnsaved] = useState(false)
  const field = useId()
  // Leaving the details ends the audition: no control for it remains on screen.
  useEffect(() => stopSample, [stopSample])
  const choose = async (voice: string): Promise<void> => {
    setSaving(true)
    setUnsaved(false)
    try {
      await configure(voice)
    } catch (_refused) {
      // The Host kept the earlier voice and the status stream still reports it; the line below says so.
      setUnsaved(true)
    } finally {
      setSaving(false)
    }
  }
  const audition = useCallback((): void => {
    /* v8 ignore next -- the audition control renders only while the Host reports voices */
    if (synthesis === undefined) return
    toggleSample({ voice: synthesis.voice, language: t('settings.sampleLanguage'), sampleRate: synthesis.sampleRate })
  }, [synthesis, t, toggleSample])
  return (
    <div className={css.settings}>
      {state !== 'ready' && (
        <p className={css.status} role="status">{t(state === 'sign-in-required' ? 'notice.sign-in-required' : 'settings.unavailable')}</p>
      )}
      {synthesis !== undefined && (
        <div className={css.voice}>
          <label htmlFor={field}>{t('settings.voice')}</label>
          <select id={field} value={synthesis.voice} disabled={saving} onChange={(event) => { void choose(event.target.value) }}>
            {synthesis.voices.map(voice => <option key={voice} value={voice}>{voice}</option>)}
          </select>
          <ReadControl
            phase={phase}
            idleLabel={t('settings.sample')}
            busyLabel={t('settings.sampleStop')}
            disabled={state !== 'ready'}
            onToggle={audition}
          />
          {unsaved && <p className={css.voiceError} role="alert">{t('settings.voiceFailed')}</p>}
        </div>
      )}
      {synthesis !== undefined && <p className={css.usage}>{t('settings.usage')}</p>}
      {notice !== null && (
        <SampleNoticeToast key={notice.seq} notice={notice} t={t} dismiss={dismissSampleNotice} />
      )}
    </div>
  )
}
