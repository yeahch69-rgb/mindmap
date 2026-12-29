const CACHE_NAME = 'project-mindmap-v4';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon-maskable-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/icon-192.svg',
  '/icons/icon-512.svg',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok && (request.mode === 'navigate' || STATIC_ASSETS.includes(url.pathname))) {
          const copy = response.clone();
          caches
            .open(CACHE_NAME)
            .then((cache) => cache.put(request, copy))
            .catch(() => {});
        }
        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);
        if (cached) return cached;
        if (request.mode === 'navigate') {
          return (
            (await caches.match('/index.html')) ||
            new Response('Offline', { status: 503, statusText: 'Offline' })
          );
        }
        return new Response('', { status: 504, statusText: 'Offline' });
      })
  );
});

self.addEventListener('push', (event) => {
  if (!event.data) return;

  try {
    const data = event.data.json();
    const options = {
      body: data.body || '새로운 업데이트가 있습니다.',
      icon: data.icon || '/icons/icon-192.png',
      badge: data.badge || '/icons/icon-192.png',
      data: data.data || {},
      vibrate: Array.isArray(data.vibrate) ? data.vibrate : [100, 50, 100],
      silent: Boolean(data.silent),
      tag: data.data?.tag || 'mindmap-notification',
      renotify: data.renotify !== undefined ? Boolean(data.renotify) : true,
      requireInteraction: Boolean(data.requireInteraction),
      ...(Array.isArray(data.actions) && data.actions.length > 0 ? { actions: data.actions } : {}),
    };

    event.waitUntil(self.registration.showNotification(data.title || 'MindSync', options));
  } catch (err) {
    console.error('Push event error:', err);
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();

  const data = event.notification.data || {};
  const action = event.action || '';

  if (
    (action === 'todo_complete' || action === 'todo_snooze_10m') &&
    data.todoActionToken
  ) {
    event.waitUntil(
      fetch('/api/spaces/todo-quick-action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          actionToken: data.todoActionToken,
          action: action === 'todo_complete' ? 'complete' : 'snooze_10m',
        }),
      })
        .then(() =>
          self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
            for (const client of clientList) {
              if (client.url.startsWith(self.location.origin)) {
                client.postMessage({
                  type: 'TODO_ALARM_UPDATED',
                  eventId: data.eventId,
                  occurrenceDate: data.occurrenceDate,
                  action,
                });
              }
            }
          })
        )
        .catch((err) => console.error('Todo quick action failed:', err))
    );
    return;
  }

  const targetUrl = data.url || (data.projectId ? `/?project=${data.projectId}` : '/');

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if (client.url.startsWith(self.location.origin) && 'focus' in client) {
          client.postMessage({
            type: 'MINDMAP_OPEN_PROJECT',
            projectId: data.projectId || null,
            url: targetUrl,
          });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
