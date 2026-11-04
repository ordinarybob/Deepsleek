/**
 * Local stand-in for the official DeepSeek API in keyless Web e2e scenarios.
 *
 * The first-run lane keeps the shipped DeepSeek adapter mounted, so a saved
 * key makes it request the official `/models` listing. The scenarios use
 * made-up keys, which the real API refuses with `401`. This stub answers every
 * request the same way, and while installed it routes this process's `fetch`
 * calls for the official origin to itself, so nothing leaves the machine.
 */
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

/** The origin the shipped adapter calls. */
const OFFICIAL_ORIGIN = 'https://api.deepseek.com'

/** One running stub; its owner disposes it with {@link DeepSeekApiStub.close}. */
export interface DeepSeekApiStub {
  /** Restore `fetch` and stop the server. */
  close(): Promise<void>
}

/**
 * Start the stub on a loopback port and route official-origin `fetch` calls to it.
 * @returns the running stub; the caller closes it after the scenario.
 */
export async function startDeepSeekApiStub(): Promise<DeepSeekApiStub> {
  const server: Server = createServer((request, response) => {
    request.resume()
    response.writeHead(401, { 'content-type': 'application/json' })
    response.end(JSON.stringify({ error: {
      message: 'Authentication Fails, Your api key is invalid',
      type: 'authentication_error', param: null, code: 'invalid_request_error',
    } }))
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => { resolve() })
  })
  const stubOrigin = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`
  const realFetch = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input)
    if (url.origin !== OFFICIAL_ORIGIN) return realFetch(input, init)
    const target = `${stubOrigin}${url.pathname}${url.search}`
    return realFetch(input instanceof Request ? new Request(target, input) : target, init)
  }
  return {
    close: async () => {
      globalThis.fetch = realFetch
      server.closeAllConnections()
      await new Promise<void>((resolve, reject) => {
        server.close((error) => { if (error === undefined) resolve(); else reject(error) })
      })
    },
  }
}
