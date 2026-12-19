/** A registered search backend with no credentials for any chat route. */
export const name = 'web-search-unconfigured'
export const inject = ['web']

/** Keep the fetch tool available while the search tool waits for credentials. */
export function apply(ctx) {
  ctx.web.registerSearchProvider({
    id: 'web-search-unconfigured',
    available: () => true,
    ready: async () => false,
    async search() {
      throw new Error('An unconfigured search provider must never be called')
    },
  })
}
