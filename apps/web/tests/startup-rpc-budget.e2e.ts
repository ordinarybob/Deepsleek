// Cold boot bounds shared settings and registered web provider reads.
// No model call or replay fixture is involved.
import type { Browser, Page, Request, Route } from 'playwright'
import { chromium } from 'playwright'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { launchWebScaffold, watchConsole, type WebScaffold } from './scaffold.ts'
import { newEnglishPage } from './support.ts'

/** One eager read plus one first-connection reset closes the pre-subscription commit window. */
const DESCRIBE_BUDGET = 2
/** One eager read, one first-connection reset and one first settings publication. */
const WEB_PROVIDER_BUDGET = 3

let scaffold: WebScaffold
let browser: Browser
let page: Page

beforeAll(async () => {
  scaffold = await launchWebScaffold()
  browser = await chromium.launch()
})

afterAll(async () => {
  await page?.close()
  await browser?.close()
  await scaffold?.close()
})

describe('startup RPC budget', () => {
  it('bounds settings and provider reads without probing a vendor key', async () => {
    page = await newEnglishPage(browser)
    watchConsole(page)
    const calls: string[] = []
    const credentials: string[][] = []
    const pending = new Set<Request>()
    const providerStarted = Promise.withResolvers<undefined>()
    let settingsFinished = 0
    let providersFinished = 0
    // Both settings answers must reach the card after it subscribes, regardless
    // of plugin load order. The eager provider request proves that subscription.
    const holdSettings = async (route: Route): Promise<void> => {
      await providerStarted.promise
      await route.continue()
    }
    await page.route('**/api/settings/describe', holdSettings)
    page.on('request', (request) => {
      const url = new URL(request.url())
      if (!url.pathname.startsWith('/api/')) return
      const method = url.pathname.slice('/api/'.length)
      calls.push(method)
      pending.add(request)
      if (method === 'web/listProviders') providerStarted.resolve(undefined)
      if (method === 'credentials/describe') {
        const body = request.postDataJSON() as { payload: { args: { refs: string[] } } }
        credentials.push(body.payload.args.refs)
      }
    })
    page.on('requestfinished', (request) => {
      pending.delete(request)
      const path = new URL(request.url()).pathname
      if (path === '/api/settings/describe') settingsFinished++
      if (path === '/api/web/listProviders') providersFinished++
    })
    page.on('requestfailed', request => pending.delete(request))
    try {
      await page.goto(scaffold.authenticatedUrl)
      await page.getByRole('textbox', { name: 'Choose workspace' }).waitFor({ timeout: 30_000 })
      await expect.poll(() => settingsFinished, { timeout: 30_000 }).toBeGreaterThanOrEqual(DESCRIBE_BUDGET)
      await expect.poll(() => providersFinished, { timeout: 30_000 }).toBeGreaterThanOrEqual(WEB_PROVIDER_BUDGET)
      await expect.poll(() => pending.size, { timeout: 30_000 }).toBe(0)
      const describeCount = calls.filter(method => method === 'settings/describe').length
      expect(describeCount, `startup /api calls:\n${calls.join('\n')}`).toBe(DESCRIBE_BUDGET)
      const providerCount = calls.filter(method => method === 'web/listProviders').length
      expect(providerCount, `startup /api calls:\n${calls.join('\n')}`).toBe(WEB_PROVIDER_BUDGET)
      // Models requests batch references. The web provider selector needs no key.
      expect(credentials).not.toContainEqual(['DEEPSEEK_API_KEY'])
    } finally {
      providerStarted.resolve(undefined)
      await page.unrouteAll({ behavior: 'wait' })
    }
  })
})
