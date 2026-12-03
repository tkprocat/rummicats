// Service worker for your-turn notifications. Some browsers (Chrome on Android) can only show notifications
// through a service worker; see public/js/notify.js. It caches nothing and only handles notification clicks.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Clicking the notification brings back the game tab, or opens the room if that tab is gone.
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || '/', self.location.origin).href;
  e.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const tab = tabs.find((c) => c.url === url) || tabs[0];
    if (tab) return tab.focus();
    return self.clients.openWindow(url);
  })());
});
