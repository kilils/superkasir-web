/* SuperKasir service worker — dibuat otomatis saat build (modules/service-worker). */
const VERSION = __VERSION__
const ASSETS = __ASSETS__
const CACHE = `sk-${VERSION}`
const SHELL = '/__shell'

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE)
    await cache.addAll(ASSETS)
    // Halaman aplikasi (SPA): satu HTML untuk semua alamat.
    const res = await fetch('/', { credentials: 'same-origin', cache: 'no-store' })
    if (res.ok) await cache.put(SHELL, res)
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key.startsWith('sk-') && key !== CACHE) await caches.delete(key)
    await self.clients.claim()
  })())
})

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return

  if (req.mode === 'navigate') {
    // Online: halaman terbaru (dan simpan). Offline: halaman tersimpan.
    event.respondWith((async () => {
      try {
        const res = await fetch(req)
        if (res.ok) (await caches.open(CACHE)).put(SHELL, res.clone())
        return res
      } catch {
        const cached = await caches.match(SHELL)
        return cached || new Response('Offline', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
      }
    })())
    return
  }

  // Manifest build Nuxt: selalu coba yang terbaru, simpan cadangan untuk offline.
  if (url.pathname.startsWith('/_nuxt/builds/')) {
    event.respondWith((async () => {
      try {
        const res = await fetch(req)
        if (res.ok) (await caches.open(CACHE)).put(req, res.clone())
        return res
      } catch {
        return (await caches.match(req)) || Response.error()
      }
    })())
    return
  }

  if (url.pathname.startsWith('/_nuxt/') || ASSETS.includes(url.pathname)) {
    event.respondWith((async () => {
      const cached = await caches.match(req, { ignoreSearch: true })
      if (cached) return cached
      const res = await fetch(req)
      if (res.ok && url.pathname.startsWith('/_nuxt/')) (await caches.open(CACHE)).put(req, res.clone())
      return res
    })())
  }
})
