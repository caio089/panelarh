const SHELL_CACHE = 'panela-casa-shell-v2'
const SHELL_FILES = [
  '/index.html',
  '/manifest.webmanifest',
  '/app-icon.svg',
  '/logo-panela-velha.png',
  '/logo-panela-horizontal.png',
]

function shouldBypass(request) {
  if (request.method !== 'GET') return true
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return true
  if (url.pathname.startsWith('/api/')) return true
  if (url.pathname.startsWith('/colaborador/')) return true
  if (url.pathname.toLowerCase().endsWith('.pdf')) return true
  if (url.searchParams.has('share') || url.searchParams.has('token')) return true
  return false
}

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(SHELL_CACHE).then((cache) => cache.addAll(SHELL_FILES)))
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(Promise.all([
    caches.keys().then((keys) => Promise.all(
      keys
        .filter((key) => (key.startsWith('panela-rh-shell-') || key.startsWith('panela-casa-shell-')) && key !== SHELL_CACHE)
        .map((key) => caches.delete(key)),
    )),
    self.clients.claim(),
  ]))
})

self.addEventListener('fetch', (event) => {
  if (shouldBypass(event.request)) return
  const url = new URL(event.request.url)
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(caches.open(SHELL_CACHE).then(async (cache) => {
      const cached = await cache.match(event.request)
      if (cached) return cached
      const response = await fetch(event.request)
      if (response.ok && response.type === 'basic') void cache.put(event.request, response.clone())
      return response
    }))
    return
  }
  if (event.request.mode !== 'navigate') return
  event.respondWith(fetch(event.request).catch(() => caches.match('/index.html')))
})

self.addEventListener('notificationclick', (event) => {
  event.notification.close()
  const path = event.notification.data?.url
  const destination = typeof path === 'string' && path.startsWith('/admin/') && !path.startsWith('//')
    ? path
    : '/admin/login'
  const url = new URL(destination, self.location.origin).href
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(async (windows) => {
    const existing = windows.find((client) => new URL(client.url).origin === self.location.origin)
    if (existing) {
      await existing.navigate(url)
      return existing.focus()
    }
    return self.clients.openWindow(url)
  }))
})
