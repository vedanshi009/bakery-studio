/* The service worker handles opt-in push only. Private order pages are never cached. */
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data?.json() ?? {};
  } catch {
    /* Generic notification if payload is malformed. */
  }
  event.waitUntil(
    self.registration.showNotification(payload.title || "Cakewalk Studio", {
      body: payload.body || "Open your studio to review your orders.",
      icon: "/icon-192.png",
      tag: payload.tag || "bakery-studio",
      data: { path: "/studio" },
    }),
  );
});
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({
        type: "window",
        includeUncontrolled: true,
      });
      const existing = windows.find((client) =>
        client.url.startsWith(self.location.origin + "/studio"),
      );
      if (existing) {
        await existing.navigate("/studio");
        return existing.focus();
      }
      return self.clients.openWindow("/studio");
    })(),
  );
});
