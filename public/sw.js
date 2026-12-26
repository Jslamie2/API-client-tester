self.addEventListener("install", (event) =>
  event.waitUntil(self.skipWaiting()),
);
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);
self.addEventListener("push", (event) => {
  let payload;
  try {
    payload = event.data?.json();
  } catch {
    payload = { body: event.data?.text() };
  }
  if (!payload || typeof payload !== "object")
    payload = { body: String(payload ?? "") };
  const at = Date.now();
  event.waitUntil(
    Promise.all([
      self.registration.showNotification(payload.title || "DashWisely", {
        body: payload.body || "",
        data: payload.data || {},
        icon: "/logo.jpeg",
        badge: "/logo.jpeg",
        // Only phones that support it vibrate. Others ignore this.
        vibrate: [200, 100, 200],
      }),
      self.clients
        .matchAll({ type: "window", includeUncontrolled: true })
        .then((windows) => {
          for (const client of windows)
            client.postMessage({ type: "PUSH_RECEIVED", payload, at });
        }),
    ]),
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
      const tester = windows.find(
        (client) => new URL(client.url).pathname === "/tester",
      );
      if (tester) return tester.focus();
      return self.clients.openWindow("/");
    })(),
  );
});
