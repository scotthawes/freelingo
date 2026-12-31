/* FreeLingo app-shell service worker (hand-rolled, no build dependency).
 *
 * - Navigations: network-first, falling back to the cached shell ('/')
 *   when offline, so the installed web app opens without a connection.
 * - Static assets (/_next/static/, images, fonts): cache-first with
 *   background revalidation.
 * - API/auth/audio endpoints are never cached: learning data and
 *   generated media always come from the server.
 */

const CACHE_NAME = 'freelingo-shell-v2'
const DATA_CACHE_NAME = 'freelingo-data-v1'
const DATA_CACHE_PREFIXES = ['/api/lessons', '/api/flashcards', '/api/study-plan', '/api/progress']
const SHELL_URLS = ['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png']

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== DATA_CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  )
})

function isStaticAsset(url) {
  return (
    url.pathname.startsWith('/_next/static/') ||
    url.pathname.startsWith('/icon') ||
    url.pathname.endsWith('.png') ||
    url.pathname.endsWith('.jpg') ||
    url.pathname.endsWith('.svg') ||
    url.pathname.endsWith('.woff2')
  )
}

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (url.pathname.startsWith('/api/auth/')) return

  // Read-only learning data: stale-while-revalidate so lessons, flashcards
  // and progress remain browsable offline; refreshed in the background.
  if (
    url.pathname.startsWith('/api/') &&
    DATA_CACHE_PREFIXES.some((prefix) => url.pathname.startsWith(prefix))
  ) {
    event.respondWith(
      caches.open(DATA_CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request)
        const network = fetch(request)
          .then((response) => {
            if (response.ok) cache.put(request, response.clone())
            return response
          })
          .catch(() => cached)
        return cached || network
      })
    )
    return
  }
  if (url.pathname.startsWith('/api/')) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          const copy = response.clone()
          caches.open(CACHE_NAME).then((cache) => cache.put('/', copy))
          return response
        })
        .catch(async () => {
          const cache = await caches.open(CACHE_NAME)
          const cached = (await cache.match('/')) || (await cache.match(request))
          return cached || Response.error()
        })
    )
    return
  }

  if (isStaticAsset(url)) {
    event.respondWith(
      caches.open(CACHE_NAME).then(async (cache) => {
        const cached = await cache.match(request)
        const network = fetch(request)
          .then((response) => {
            if (response.ok) cache.put(request, response.clone())
            return response
          })
          .catch(() => cached)
        return cached || network
      })
    )
  }
})
