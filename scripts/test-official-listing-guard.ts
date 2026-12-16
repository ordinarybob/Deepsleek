/**
 * Keep unit suites from requesting the official DeepSeek model listing.
 *
 * When the public endpoint is explicitly configured, an authenticated route with
 * its built-in catalog can request the official model list. Reject that request
 * immediately in unit suites so they stay offline and use the catalog fallback.
 * Listing tests replace fetch with their own responses.
 * @module
 */

/** The listing endpoint of the official DeepSeek API. */
const OFFICIAL_LISTING = 'https://api.deepseek.com/models'

const ambientFetch = globalThis.fetch
globalThis.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : input instanceof URL ? input.href : input
  if (url === OFFICIAL_LISTING) {
    return Promise.reject(new TypeError(`unit suites do not reach ${OFFICIAL_LISTING}; answer it with a fetch stub`))
  }
  return ambientFetch(input, init)
}
