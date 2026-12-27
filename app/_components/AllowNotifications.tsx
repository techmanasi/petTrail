"use client";

import { useEffect, useState } from "react";
import { api } from "@/contracts/http";
import { PrimaryButton, SecondaryButton } from "@/ui";
import { deviceSubscription, pushSupported, saveSubscription, subscribeDevice, unsubscribeDevice } from "./pushDevice";

export type NotifyState = "loading" | "unsupported" | "unavailable" | "blocked" | "off" | "on";

const TEXT: Record<Exclude<NotifyState, "loading">, string> = {
  unsupported: "This browser cannot show notifications. On an iPhone, add PetTrail to the home screen first.",
  unavailable: "Notifications are not set up on this server yet.",
  blocked: "Notifications are blocked. Allow them for this site in your browser settings, then reload.",
  off: "Get an alert on this device about a likely sighting of your pet, or a pet lost near you.",
  on: "Notifications are on for this device.",
};

export function NotificationsView({ state, busy, error, onAllow, onStop }: {
  state: NotifyState; busy: boolean; error: string; onAllow: () => void; onStop: () => void;
}) {
  return (
    <section className="pt-stack" aria-labelledby="notify-heading" style={{ border: "var(--border-width) solid var(--ink)", backgroundColor: "var(--field)", padding: "12px" }}>
      <h2 id="notify-heading" className="pt-heading">Notifications</h2>
      <p role="status" style={{ margin: 0 }}>{state === "loading" ? "Checking this device…" : TEXT[state]}</p>
      {state === "off" && <PrimaryButton type="button" disabled={busy} onClick={onAllow}>Allow notifications</PrimaryButton>}
      {state === "on" && <SecondaryButton type="button" disabled={busy} onClick={onStop}>Turn off on this device</SecondaryButton>}
      {error && <p role="alert" className="pt-field-error">{error}</p>}
    </section>
  );
}

/** Asks for the browser's permission only when the button is pressed. */
export function AllowNotifications() {
  const [state, setState] = useState<NotifyState>("loading");
  const [publicKey, setPublicKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function look(): Promise<NotifyState> {
      if (!pushSupported()) return "unsupported";
      const response = await fetch(api.pushKey.path, { cache: "no-store" });
      const key = api.pushKey.response.parse(await response.json()).publicKey;
      if (!key) return "unavailable";
      if (!cancelled) setPublicKey(key);
      if (Notification.permission === "denied") return "blocked";
      const existing = await deviceSubscription();
      // A subscription saved under another account does not count as on.
      return existing && await saveSubscription(existing).then(() => true, () => false) ? "on" : "off";
    }
    look().then(
      value => { if (!cancelled) setState(value); },
      () => { if (!cancelled) setState("unavailable"); },
    );
    return () => { cancelled = true; };
  }, []);

  async function allow() {
    setBusy(true);
    setError("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "blocked" : "off");
        return;
      }
      await subscribeDevice(publicKey);
      setState("on");
    } catch (failure) {
      setError(failure instanceof Error && failure.message ? failure.message : "Could not turn notifications on.");
    } finally {
      setBusy(false);
    }
  }

  async function stop() {
    setBusy(true);
    setError("");
    try {
      await unsubscribeDevice();
      setState("off");
    } catch {
      setError("Could not turn notifications off. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <NotificationsView state={state} busy={busy} error={error} onAllow={() => void allow()} onStop={() => void stop()} />;
}
