self.addEventListener('push', event => {
  event.waitUntil(self.registration.showNotification('Home', {
    body: 'It’s been a week. Open Home when you’re ready.',
    icon: '/home-192.png',
    tag: 'home-inactivity',
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(openHome());
});

async function openHome() {
  const home = new URL('/home', self.location.origin).href;
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const open = windows.find(client => client.url === home);
  if (open) return open.focus();

  return self.clients.openWindow(home);
}
