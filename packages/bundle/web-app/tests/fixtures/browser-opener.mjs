// Exercise the Windows wait path on every platform without invoking a real browser.
import { EventEmitter } from 'node:events'
import { registerHooks } from 'node:module'

Object.defineProperty(process, 'platform', { value: 'win32' })
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'open') return { shortCircuit: true, url: import.meta.url }
    return nextResolve(specifier, context)
  },
})

export default async function open(url) {
  console.log(url)
  const launcher = new EventEmitter()
  launcher.ref = () => setImmediate(() => launcher.emit('close', Number(process.env.LAUNCHER_EXIT_CODE)))
  return launcher
}
