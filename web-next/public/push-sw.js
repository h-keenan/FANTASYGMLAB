// Web Push service worker. Shows the notification and opens its link on tap.
// Payload shape is set by modules/web_push.py: { title, body, data: { url, category, ... } }.
self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_err) {
    payload = {};
  }
  const title = payload.title || "FantasyDesk";
  event.waitUntil(
    self.registration.showNotification(title, {
      body: payload.body || "",
      icon: "/icons/icon-192.png",
      data: payload.data || {},
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  let target = typeof data.url === "string" && data.url.startsWith("/") ? data.url : "/";
  // Carry the alert type to the opened page (components/PushKeepPrompt.tsx reads and strips ?push=).
  if (typeof data.category === "string" && data.category) {
    const next = new URL(target, self.location.origin);
    next.searchParams.set("push", data.category);
    target = next.pathname + next.search + next.hash;
  }
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((windows) => {
      for (const client of windows) {
        if ("focus" in client) {
          client.navigate(target);
          return client.focus();
        }
      }
      return self.clients.openWindow(target);
    }),
  );
});
