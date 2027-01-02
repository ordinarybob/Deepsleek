/** Private child entry shared by Node and the packaged SDK. */
import { isSea } from 'node:sea'

try {
  const url = URL.parse(process.argv[2])
  if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) throw new Error('browser launcher requires an HTTP(S) URL')
  const { default: open } = await import('open')
  const launcher = await open(url.href).catch(error => {
    // Let open select PowerShell on WSL. Linux cannot execute its bundled xdg-open from a snapshot.
    if (process.platform === 'linux' && isSea() && error.code === 'ENOENT' && error.path?.endsWith('/xdg-open')) {
      return open(url.href, { app: { name: 'xdg-open' } })
    }
    throw error
  })
  if (process.platform === 'win32') {
    // open resolves at PowerShell spawn; keep it referenced until that launcher hands the URL to Windows.
    const code = launcher.exitCode ?? await new Promise((resolve, reject) => {
      function onError(error) {
        launcher.off('close', onClose)
        reject(error)
      }
      function onClose(code) {
        launcher.off('error', onError)
        resolve(code)
      }
      launcher.ref()
      launcher.once('error', onError)
      launcher.once('close', onClose)
    })
    if (code !== 0) throw new Error('browser operating-system launcher exited with code ' + String(code))
  }
  process.exitCode = 0
} catch (error) {
  // The parent turns this exit into the manual-URL warning.
  console.error(error)
  process.exitCode = 1
}
