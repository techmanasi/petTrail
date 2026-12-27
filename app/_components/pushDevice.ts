// This browser's push subscription: looking it up, saving it and removing it.
import { api } from "@/contracts/http";

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export async function deviceSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return await registration?.pushManager.getSubscription() ?? null;
}

/** Stores the subscription for the signed-in owner and returns its id. Safe to repeat. */
export async function saveSubscription(subscription: PushSubscription): Promise<string> {
  const { endpoint, keys } = subscription.toJSON();
  const response = await fetch(api.subscribe.path, {
    method: api.subscribe.method, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth } }),
  });
  if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? "Could not turn notifications on.");
  return api.subscribe.response.parse(await response.json()).id;
}

export async function subscribeDevice(publicKey: string): Promise<void> {
  await navigator.serviceWorker.register("/sw.js");
  const registration = await navigator.serviceWorker.ready;
  const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey });
  await saveSubscription(subscription);
}

/** Stops alerts to this browser, on the server and in the browser. */
export async function unsubscribeDevice(): Promise<void> {
  const subscription = await deviceSubscription();
  if (!subscription) return;
  // If it belongs to another account the server refuses; the browser side is still removed.
  const id = await saveSubscription(subscription).catch(() => null);
  if (id) await fetch(api.unsubscribe.path.replace(":id", id), { method: api.unsubscribe.method });
  await subscription.unsubscribe();
}
