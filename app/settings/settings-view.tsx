"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AllowNotifications } from "@/app/_components/AllowNotifications";
import { readApiError } from "@/app/_components/apiError";
import type { AlertKind, AlertSettings, Pause } from "@/contracts/alerts";
import { api } from "@/contracts/http";
import { ChoiceChip, FlyerHeader, Screen, SecondaryButton } from "@/ui";

export type SettingsState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "signedOut" }
  | { status: "ready"; settings: AlertSettings };

const PAUSES: [Exclude<Pause, "off">, string][] = [
  ["1h", "1 hour"], ["6h", "6 hours"], ["12h", "12 hours"], ["1d", "1 day"], ["always", "Always"],
];
const SECTIONS: [AlertKind, string, string][] = [
  ["sighting", "Sightings of my pets", "When somebody reports a sighting that may be your pet. Sightings still appear in Owner HQ while paused."],
  ["nearby", "Lost pets near me", "When a pet is reported lost near your home area. You also need to turn on nearby alerts."],
];

export function alertStatus({ paused, until }: AlertSettings["sighting"]) {
  if (!paused) return "Alerts are on.";
  if (!until) return "Alerts are off until you turn them on.";
  const time = new Date(until).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  return `Alerts are paused until ${time}.`;
}

export function SettingsView({ state, busy, error, onPause, onRetry }: {
  state: SettingsState; busy: boolean; error: string;
  onPause: (kind: AlertKind, pause: Pause) => void; onRetry: () => void;
}) {
  const header = <FlyerHeader title="Settings" status="Alerts · Test data only" />;
  const back = <Link className="pt-btn pt-btn-secondary" href="/pet">Back to my pets</Link>;

  if (state.status === "signedOut") {
    return (
      <Screen header={header} action={<>
        <Link className="pt-btn pt-btn-primary" href="/pet">Log in or sign up</Link>
      </>}>
        <p>Log in to change your alerts.</p>
      </Screen>
    );
  }

  return (
    <Screen header={header} action={back}>
      {state.status === "loading" && <p role="status">Loading…</p>}
      {state.status === "error" && <>
        <p role="alert">Could not load your settings.</p>
        <SecondaryButton onClick={onRetry}>Try again</SecondaryButton>
      </>}
      {state.status === "ready" && <AllowNotifications />}
      {state.status === "ready" && SECTIONS.map(([kind, title, detail]) => (
        <section key={kind} className="pt-stack" aria-labelledby={`alerts-${kind}`}>
          <h2 id={`alerts-${kind}`} className="pt-heading">{title}</h2>
          <p style={{ margin: 0 }}>{detail}</p>
          <p role="status" style={{ margin: 0, fontWeight: 600 }}>{alertStatus(state.settings[kind])}</p>
          {state.settings[kind].paused && (
            <SecondaryButton disabled={busy} onClick={() => onPause(kind, "off")}>Turn alerts on</SecondaryButton>
          )}
          <p className="pt-data" style={{ margin: 0 }}>Pause for</p>
          <div className="pt-row" role="group" aria-label={`Pause ${title.toLowerCase()}`} style={{ flexWrap: "wrap" }}>
            {PAUSES.map(([value, label]) => (
              <ChoiceChip key={value} label={label} disabled={busy}
                selected={value === "always" && state.settings[kind].paused && !state.settings[kind].until}
                onClick={() => onPause(kind, value)} />
            ))}
          </div>
        </section>
      ))}
      {error && <p role="alert" className="pt-field-error">{error}</p>}
    </Screen>
  );
}

export function Settings() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<SettingsState>({ status: "loading" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      const response = await fetch(api.getAlertSettings.path, { cache: "no-store", signal: controller.signal });
      if (response.status === 401) return { status: "signedOut" } as const;
      if (!response.ok) throw new Error(String(response.status));
      return { status: "ready", settings: api.getAlertSettings.response.parse(await response.json()) } as const;
    })().then(
      value => { if (!controller.signal.aborted) setState(value); },
      () => { if (!controller.signal.aborted) setState({ status: "error" }); },
    );
    return () => controller.abort();
  }, [attempt]);

  async function onPause(kind: AlertKind, pause: Pause) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(api.setAlertPause.path, {
        method: api.setAlertPause.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ kind, pause }),
      });
      if (!response.ok) {
        setError(await readApiError(response, "Could not save"));
        return;
      }
      setState({ status: "ready", settings: api.setAlertPause.response.parse(await response.json()) });
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <SettingsView state={state} busy={busy} error={error}
    onPause={(kind, pause) => void onPause(kind, pause)} onRetry={() => setAttempt(n => n + 1)} />;
}
