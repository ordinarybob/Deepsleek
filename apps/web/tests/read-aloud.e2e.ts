// The shipped registry, pacing loop, Remote, Web Audio and settings service run end to end.
// Only the synthesizer is local to this scenario. It produces timed silence without an account or network.
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { SynthesisInput, SynthesisProviderId } from '@deepseek-ai/dsh-text-to-speech'
import { fileURLToPath } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright'
import { afterAll, beforeAll, describe, expect, it, onTestFailed } from 'vitest'
import {
  captureStableAria, compareOrRefreshGolden, launchWebScaffold, parseSeedFixture, renderSeedFixture, seedSession, watchConsole,
  webSnapshotMode, type WebScaffold,
} from './scaffold.ts'
import { newEnglishPage, saveFailureShot } from './support.ts'

const OVERLAY = fileURLToPath(new URL('./fixtures/read-aloud/cordis.patch.yml', import.meta.url))
const BUNDLE = fileURLToPath(new URL('../../../packages/experimental/read-aloud-bundle', import.meta.url))
// Borrowed read-only: this scenario needs any settled user and assistant pair, not a new recording.
const SEED = fileURLToPath(new URL('../../../snapshots/web/seeded-history/session.v3.jsonl', import.meta.url))
const READING_EXPECTED = fileURLToPath(new URL('./expected/read-aloud/reading.expected.md', import.meta.url))
const MODE = webSnapshotMode()

/** Four sentences of about six seconds each: with a five-second target every sentence is one segment. */
const SENTENCES = [
  'Reading aloud sends a reply to speech synthesis one short segment at a time instead of all at once.',
  'The following segment is requested only when the audio that already arrived has nearly been played.',
  'Stopping in the middle therefore leaves every later segment unsent, and nothing is billed for them.',
  'This closing sentence is never synthesized when the listener stops the reading during the second one.',
]
const REPLY = `${SENTENCES.join('\n\n')}\n\n\`\`\`sh\necho "code is not read aloud"\n\`\`\``

/** Replace the text of the borrowed recording's final assistant message, in its content and in its stream. */
function replyFixture(raw: string): string {
  const decoded = parseSeedFixture(raw)
  const last = decoded.events.findLast(event => event.type === 'assistant/message')
  const events = decoded.events.map((event) => {
    if (event !== last || event.type !== 'assistant/message') return event
    const index = event.data.message.content.findIndex(block => block.type === 'text')
    if (index < 0) throw new Error('borrowed final assistant message has no text block')
    let delta = false
    const text = { type: 'text' as const, text: REPLY }
    return { ...event, data: {
      ...event.data,
      message: { ...event.data.message, content: event.data.message.content.map((block, at) => at === index ? text : block) },
      stream: event.data.stream.flatMap((record) => {
        if (record.type !== 'chunk' || !('index' in record.chunk) || record.chunk.index !== index) return [record]
        if (record.chunk.type === 'block-end') return [{ ...record, chunk: { ...record.chunk, block: text } }]
        if (record.chunk.type !== 'text-delta') return [record]
        if (delta) return []
        delta = true
        return [{ ...record, chunk: { ...record.chunk, text: REPLY } }]
      }),
    } }
  })
  return renderSeedFixture(decoded.headerLine, events)
}

/** A provider mounted through the same Host registry as a speech plugin. */
function synthesisDouble(scaffold: WebScaffold) {
  const requests: { at: number; body: SynthesisInput }[] = []
  const control = { failNext: false }
  // The built registry and the Host's error classifier must share the same class identity.
  const { SpeechSynthesisError } = createRequire(import.meta.url)('@deepseek-ai/dsh-text-to-speech') as typeof import('@deepseek-ai/dsh-text-to-speech')
  const close = scaffold.ctx.textToSpeech.register({
    info: {
      id: brandString<SynthesisProviderId>('fixture-speech'), name: 'Fixture speech', location: 'host-local',
      audio: { encoding: 'pcm-s16le', sampleRate: 24_000 }, maxCharacters: 2000, voices: ['First', 'Second'],
    },
    async *synthesize(body, signal) {
      signal.throwIfAborted()
      requests.push({ at: performance.now(), body })
      if (control.failNext) {
        control.failNext = false
        throw new SpeechSynthesisError('rate-limited', 'busy')
      }
      // 70 ms per letter of 24 kHz 16-bit mono PCM, the estimate the Host segments by.
      const samples = Math.round(body.text.replace(/[^A-Za-z]/g, '').length * 0.07 * 24_000)
      yield new Uint8Array(samples * 2)
    },
  })
  return { requests, control, close }
}

describe.skipIf(MODE === 'record')('web e2e: paced read-aloud of a settled reply', () => {
  let scaffold: WebScaffold
  let browser: Browser
  let page: Page
  let tripwire: ReturnType<typeof watchConsole>
  let services: ReturnType<typeof synthesisDouble>

  beforeAll(async () => {
    scaffold = await launchWebScaffold({
      profile: { packages: [{ dir: BUNDLE, enabled: true }] }, extraOverlayPath: OVERLAY,
    })
    services = synthesisDouble(scaffold)
    await seedSession(scaffold, replyFixture(await readFile(SEED, 'utf8')), 'read-aloud-web-e2e')
    browser = await chromium.launch()
    page = await newEnglishPage(browser)
    tripwire = watchConsole(page)
    await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
    await page.waitForSelector('[class*="frame"]', { timeout: 30_000 })
  }, 120_000)

  afterAll(async () => {
    await browser?.close()
    await services?.close()
    await scaffold?.close()
  })

  it('synthesizes one segment per request as playback advances, stops on a second click, and reports a failed request', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-read-aloud'))
    const groupRow = page.locator('[role="treeitem"]').first()
    await groupRow.waitFor({ timeout: 15_000 })
    await groupRow.click()
    const sessionRow = page.locator('[role="treeitem"]').nth(1)
    await sessionRow.waitFor({ timeout: 10_000 })
    await sessionRow.click()
    await expect.poll(() => page.getByText(SENTENCES[0]!, { exact: true }).count(), { timeout: 15_000 }).toBe(1)

    // The control appears once the Host reports a configured provider; nothing was synthesized to show it.
    const read = page.getByRole('button', { name: 'Read aloud', exact: true })
    await read.waitFor({ timeout: 15_000 })
    expect(services.requests).toHaveLength(0)
    await read.click()
    await expect.poll(() => services.requests.length, { timeout: 15_000 }).toBe(1)
    expect(services.requests[0]).toMatchObject({
      body: { text: SENTENCES[0], voice: 'First' },
    })
    const stop = page.getByRole('button', { name: 'Stop reading', exact: true })
    await stop.waitFor({ timeout: 10_000 })
    await expect.poll(() => stop.getAttribute('data-read-aloud'), { timeout: 10_000 }).toBe('playing')
    await compareOrRefreshGolden(READING_EXPECTED, await captureStableAria(page, '[data-turn-tail]', scaffold.workspaceCwd), MODE)

    // An earlier reply shows its action row only on hover or focus. This transcript has one reply, so its row is put in
    // that mode to check what a reading relies on: an action in progress keeps the row visible by itself.
    const tail = page.locator('[data-turn-tail]')
    const rowOpacity = (): Promise<string> => tail.locator('[data-clock="end"]').evaluate(element => getComputedStyle(element).opacity)
    const leaveRow = async (): Promise<void> => {
      await page.mouse.move(5, 5)
      await page.evaluate(() => { if (document.activeElement instanceof HTMLElement) document.activeElement.blur() })
    }
    await tail.evaluate((element) => { element.setAttribute('data-actions-reveal', 'hover') })
    await leaveRow()
    await expect.poll(rowOpacity, { timeout: 5000 }).toBe('1')

    // The second sentence is requested only after playback has consumed half of the first: about three seconds in.
    await expect.poll(() => services.requests.length, { timeout: 20_000 }).toBeGreaterThanOrEqual(2)
    expect(services.requests[1]!.body.text).toBe(SENTENCES[1])
    expect(services.requests[1]!.at - services.requests[0]!.at).toBeGreaterThan(2000)

    // Stopping leaves the rest of the reply unsent. A slow host may have reached the third sentence by now, never the last.
    await stop.click()
    await read.waitFor({ timeout: 10_000 })
    const sent = services.requests.length
    expect(sent).toBeLessThan(SENTENCES.length)
    expect(services.requests.map(request => request.body.text)).toEqual(SENTENCES.slice(0, sent))
    await leaveRow()
    await expect.poll(rowOpacity, { timeout: 5000 }).toBe('0')
    await tail.evaluate((element) => { element.setAttribute('data-actions-reveal', 'always') })

    // A failed request ends the reading with a notice; the control returns and continues at that segment.
    services.control.failNext = true
    await read.click()
    const busy = page.getByRole('alert').filter({ hasText: 'Too many speech synthesis requests' })
    await expect.poll(() => busy.count(), { timeout: 15_000 }).toBe(1)
    await read.waitFor({ timeout: 10_000 })
    await read.click()
    await expect.poll(() => services.requests.length, { timeout: 15_000 }).toBe(sent + 2)
    expect(services.requests.slice(sent).map(request => request.body.text)).toEqual([SENTENCES[0], SENTENCES[0]])
    await page.getByRole('button', { name: 'Stop reading', exact: true }).click()
    await read.waitFor({ timeout: 10_000 })
    expect(tripwire.pageErrors).toEqual([])
  }, 120_000)

  it('explains which provider receives the reply in the bundle details', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-read-aloud-details'))
    await page.getByRole('button', { name: 'Plugins', exact: true }).click()
    const card = page.locator('[data-plugin-package="@deepseek-ai/dsh-read-aloud-bundle"]')
    await card.getByRole('button').first().click()
    const usage = 'Reading sends one segment of the reply at a time to your configured provider. Stopping playback prevents further submissions. '
      + 'Supported languages and fees depend on the provider.'
    await page.getByText(usage, { exact: true }).waitFor({ timeout: 15_000 })
    expect(await page.getByRole('button', { name: 'Sign in to DeepSeek', exact: true }).count()).toBe(0)
    expect(tripwire.pageErrors).toEqual([])
  }, 60_000)

  it('plays a sample of the saved voice, saves another voice on the Host, and reads the reply in it', async () => {
    onTestFailed(() => saveFailureShot(page, 'web-e2e-read-aloud-voice'))
    // The bundle details of the previous case are still open.
    const voice = page.getByRole('combobox', { name: 'Voice', exact: true })
    await voice.waitFor({ timeout: 15_000 })
    expect(await voice.inputValue()).toBe('First')
    expect(await voice.locator('option').allInnerTexts()).toEqual(['First', 'Second'])
    const before = services.requests.length
    const listen = page.getByRole('button', { name: 'Listen', exact: true })
    await listen.click()
    await expect.poll(() => services.requests.length, { timeout: 15_000 }).toBe(before + 1)
    // The sentence is the Host's own; the page sent only the voice and its language.
    expect(services.requests[before]!.body)
      .toEqual({ text: 'Hello, this is how read aloud sounds.', voice: 'First' })
    const stop = page.getByRole('button', { name: 'Stop', exact: true })
    await stop.waitFor({ timeout: 10_000 })
    await expect.poll(() => stop.getAttribute('data-read-aloud'), { timeout: 10_000 }).toBe('playing')
    // The sample ends by itself once its two seconds of audio played out.
    await listen.waitFor({ timeout: 15_000 })

    // The field shows what the Host holds, so the new value appears only after the Host saved and reported it.
    await voice.selectOption('Second')
    await expect.poll(() => scaffold.ctx.textToSpeech.snapshot().providers.find(provider => provider.id === 'fixture-speech')?.voice,
      { timeout: 15_000 }).toBe('Second')
    await expect.poll(() => voice.inputValue(), { timeout: 15_000 }).toBe('Second')
    await expect.poll(() => voice.isDisabled(), { timeout: 10_000 }).toBe(false)
    expect(await page.getByRole('alert').count()).toBe(0)
    await listen.click()
    await expect.poll(() => services.requests.length, { timeout: 15_000 }).toBe(before + 2)
    expect(services.requests[before + 1]!.body.voice).toBe('Second')

    // Leaving the details stops the sample; a reading started afterwards uses the saved voice.
    await page.locator('[role="treeitem"]').nth(1).click()
    const read = page.getByRole('button', { name: 'Read aloud', exact: true })
    await read.waitFor({ timeout: 15_000 })
    await read.click()
    await expect.poll(() => services.requests.length, { timeout: 15_000 }).toBe(before + 3)
    expect(services.requests[before + 2]!.body).toMatchObject({ text: SENTENCES[0], voice: 'Second' })
    await page.getByRole('button', { name: 'Stop reading', exact: true }).click()
    await read.waitFor({ timeout: 10_000 })
    expect(tripwire.pageErrors).toEqual([])
  }, 90_000)
})
