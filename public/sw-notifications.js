// Service Worker notification handlers for TechAssist Technician PWA
// Supports both foreground/background local showNotification() and Web Push payloads.

self.addEventListener('push', function (event) {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (e) {
    payload = { body: event.data ? event.data.text() : 'New support ticket alert.' };
  }

  const priority = String(payload.priority || 'medium').toLowerCase();
  const ticketId = payload.ticketId || '';
  const title = payload.title || 'TechAssist — New Ticket Booked';
  const body = payload.body || 'Open the Technician App to view ticket details.';
  const targetUrl = ticketId
    ? '/technician?ticket=' + encodeURIComponent(ticketId)
    : '/technician';

  const vibratePattern =
    priority === 'urgent'
      ? [250, 100, 250, 100, 350]
      : priority === 'high'
      ? [200, 100, 200]
      : [120];

  const options = {
    body: body,
    icon: '/pwa-192x192.png',
    badge: '/pwa-192x192.png',
    tag: payload.tag || ('ticket-' + (ticketId || Date.now())),
    renotify: true,
    requireInteraction: priority === 'urgent' || priority === 'high',
    vibrate: vibratePattern,
    data: {
      ticketId: ticketId,
      priority: priority,
      url: targetUrl,
    },
    actions: [{ action: 'open', title: 'View Ticket' }],
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();

  const data = event.notification.data || {};
  const ticketId = data.ticketId || '';
  const targetUrl =
    data.url ||
    (ticketId ? '/technician?ticket=' + encodeURIComponent(ticketId) : '/technician');

  event.waitUntil(
    self.clients
      .matchAll({ type: 'window', includeUncontrolled: true })
      .then(function (clientList) {
        for (let i = 0; i < clientList.length; i++) {
          const client = clientList[i];
          if (client.url.startsWith(self.location.origin) && 'focus' in client) {
            client.postMessage({
              type: 'OPEN_TICKET',
              ticketId: ticketId,
              url: targetUrl,
            });
            return client.focus();
          }
        }
        if (self.clients.openWindow) {
          return self.clients.openWindow(targetUrl);
        }
        return undefined;
      })
  );
});
