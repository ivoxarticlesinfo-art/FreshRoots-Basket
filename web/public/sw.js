const CACHE = 'freshroots-v3'

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll([
        './',
        './manifest.webmanifest',
        './freshroots-basket-logo.svg',
        './freshroots-basket-icon.svg',
        './images/hero.webp',
        './images/leafy.webp',
        './images/fruiting.webp',
        './images/roots.webp',
        './images/alliums.webp',
        './images/legumes.webp',
        './images/mushrooms.webp',
        './images/exotic.webp',
        './images/organic.webp',
        './images/recipe.webp',
      ]))
      .then(() => self.skipWaiting()),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys
        .filter((key) => key !== CACHE)
        .map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            event.waitUntil(caches.open(CACHE).then((cache) => cache.put('./', response.clone())))
          }
          return response
        })
        .catch(async () => (await caches.match('./')) || new Response('FreshRoots is offline. Reconnect and try again.', {
          status: 503,
          headers: { 'Content-Type': 'text/plain; charset=utf-8' },
        })),
    )
    return
  }

  event.respondWith(
    caches.match(request).then((cached) => cached || fetch(request).then((response) => {
      if (response.ok) {
        event.waitUntil(caches.open(CACHE).then((cache) => cache.put(request, response.clone())))
      }
      return response
    })),
  )
})
