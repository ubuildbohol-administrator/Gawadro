import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'

// connect-src 'none' blocks fetch, XHR, WebSocket and beacons, including to our own site.
// Workers start from blobs, so they inherit this policy without any server configuration.
// 'self' in worker-src is for sw.js, which keeps the app's own files for offline use.
const CSP = [
  "default-src 'none'",
  "script-src 'self'",
  "worker-src 'self' blob:",
  "style-src 'self'",
  'img-src blob: data:',
  "font-src 'self'", // the interface font; certificate fonts are inside the scripts
  "connect-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ')

export default defineConfig({
  base: './', // works from any folder on any static host
  build: { modulePreload: { polyfill: false }, chunkSizeWarningLimit: 3000 },
  worker: { format: 'es' },
  plugins: [
    {
      name: 'licenses', // the font and library licenses must travel with the built site
      generateBundle() {
        this.emitFile({ type: 'asset', fileName: 'LICENSES.md', source: readFileSync('LICENSES.md') })
      },
    },
    {
      name: 'offline',
      apply: 'build',
      generateBundle: {
        order: 'post', // after every other file is known
        handler(_, bundle) {
          const files = ['./', ...Object.keys(bundle).filter((f) => f !== 'index.html')]
          const version = createHash('sha256')
          for (const part of [files.join(), CSP, readFileSync('index.html'), readFileSync('LICENSES.md')]) version.update(part)
          const head = `const VERSION = '${version.digest('hex').slice(0, 12)}'\nconst FILES = ${JSON.stringify(files)}\n`
          this.emitFile({ type: 'asset', fileName: 'sw.js', source: head + readFileSync('src/sw.js', 'utf8') })
        },
      },
    },
    {
      name: 'csp',
      apply: 'build', // the dev server needs a WebSocket and inline styles
      transformIndexHtml: () => [
        { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
      ],
    },
  ],
  test: { include: ['tests/*.test.ts'], testTimeout: 60_000 },
})
