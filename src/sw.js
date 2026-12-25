// Keeps a copy of the app's own files so it opens without a connection.
// It never receives attendee data: the page only ever tells it to update, and it stores only the listed files.
// vite.config.ts fills in VERSION and FILES.
const CACHE = `seminar-certificates-${VERSION}`

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))))
})
// A new version waits until every open tab of the old one is closed, so files of two versions never mix.
// "Update now" skips the wait, but only when no other tab would be left on the old version.
self.addEventListener('message', (e) => {
  if (e.data !== 'update') return
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((tabs) =>
    tabs.some((t) => t.id !== e.source.id && t.url.startsWith(self.registration.scope)) ? e.source.postMessage('other tabs') : self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith('seminar-certificates-') && k !== CACHE).map((k) => caches.delete(k)))))
})
self.addEventListener('fetch', (e) => {
  const scope = self.registration.scope
  const url = e.request.url.split(/[?#]/)[0]
  const file = url === `${scope}index.html` ? scope : url
  if (e.request.method !== 'GET' || !FILES.some((f) => new URL(f, scope).href === file)) return
  e.respondWith(caches.open(CACHE).then((c) => c.match(file, { ignoreVary: true })).then((hit) => hit ?? fetch(e.request)))
})
