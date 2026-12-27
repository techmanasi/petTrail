// Shows PetTrail alerts and opens the matching screen when one is tapped.
self.addEventListener("push", (event) => {
  let alert = {};
  try {
    alert = event.data.json();
  } catch {
    // A push without readable content still has to show something.
  }
  event.waitUntil(self.registration.showNotification(alert.title || "PetTrail", {
    body: alert.body || "Open PetTrail to check.",
    tag: alert.candidateId || alert.petId || "pettrail",
    data: { url: alert.url || "/" },
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only the path is used, so a notification can never open another site.
  const target = new URL(event.notification.data.url, self.location.origin);
  event.waitUntil(self.clients.openWindow(target.pathname + target.search));
});
