// Install the fake operating-system opener in the helper process, then run the shipped entry.
import { registerHooks } from 'node:module'

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'open') return { shortCircuit: true, url: new URL('./open.mjs', import.meta.url).href }
    return nextResolve(specifier, context)
  },
})

await import(new URL('./browser-opener.mjs', import.meta.resolve('@deepseek-ai/dsh-web-app/package.json')))
