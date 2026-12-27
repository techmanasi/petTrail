// This browser's push subscription: looking it up, saving it and removing it.
import { api } from "@/contracts/http";

export const pushSupported = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

export async function deviceSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await navigator.serviceWorker.getRegistration();
  return await registration?.pushManager.getSubscription() ?? null;
}

class SaveError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
  }
}

/** Drops a browser subscription that another account left behind. */
export async function releaseForeignSubscription(): Promise<void> {
  const subscription = await deviceSubscription();
  if (!subscription) return;
  await saveSubscription(subscription).catch(async error => {
    if (error instanceof SaveError && error.code === "endpoint_in_use") await subscription.unsubscribe();
  });
}

/** Stores the subscription for the signed-in owner and returns its id. Safe to repeat. */
export async function saveSubscription(subscription: PushSubscription): Promise<string> {
  const { endpoint, keys } = subscription.toJSON();
  const response = await fetch(api.subscribe.path, {
    method: api.subscribe.method, headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint, keys: { p256dh: keys?.p256dh, auth: keys?.auth } }),
  });
  if (!response.ok) {
    const failure = await response.json().catch(() => null);
    throw new SaveError(failure?.message ?? "Could not turn notifications on.", failure?.code);
  }
  return api.subscribe.response.parse(await response.json()).id;
}

export async function subscribeDevice(publicKey: string): Promise<void> {
  await navigator.serviceWorker.register("/sw.js");
  const registration = await navigator.serviceWorker.ready;
  const options = { userVisibleOnly: true, applicationServerKey: publicKey };
  const subscription = await registration.pushManager.subscribe(options);
  try {
    await saveSubscription(subscription);
  } catch (error) {
    if (!(error instanceof SaveError) || error.code !== "endpoint_in_use") throw error;
    // Another account used this browser. A new address takes its place and stops its alerts here.
    await subscription.unsubscribe();
    await saveSubscription(await registration.pushManager.subscribe(options));
  }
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
