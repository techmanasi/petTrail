"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { AllowNotifications } from "@/app/_components/AllowNotifications";
import { LocationPicker } from "@/app/_components/LocationPicker";
import { parseCoordinates } from "@/app/_components/locationHelpers";
import { showFirstError } from "@/app/_components/showFirstError";
import { api } from "@/contracts/http";
import { ChoiceChip, FlyerHeader, PrimaryButton, Screen, SecondaryButton, TextField } from "@/ui";
import { send } from "../client";

export type NearbyState = { signedIn: boolean; home: { generalArea: string; lat: number; lon: number } | null };

export const NOTICE_VERSION = "nearby-v1";

export function roundCoordinate(value: number) {
  return Number(value.toFixed(2));
}

export async function optIn(generalArea: string, point: { lat: number; lon: number }) {
  const consent = api.giveConsent.response.parse(await send(api.giveConsent.method, api.giveConsent.path, {
    purpose: "nearby_alerts", noticeVersion: NOTICE_VERSION, recipients: ["PetTrail"], countries: ["POC region"], method: "toggle",
  }));
  // Only the rounded point leaves the device.
  await send(api.optInNearby.method, api.optInNearby.path, {
    generalArea, center: { lat: roundCoordinate(point.lat), lon: roundCoordinate(point.lon) }, consentId: consent.id,
  });
}

export function NearbyAlerts({ state }: { state: NearbyState }) {
  const router = useRouter();
  const form = useRef<HTMLDivElement>(null);
  const [area, setArea] = useState(state.home?.generalArea ?? "");
  const [coords, setCoords] = useState({ latText: "", lonText: "" });
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<{ area?: string; location?: string; lat?: string; lon?: string; consent?: string; request?: string }>({});

  const header = <FlyerHeader title="Nearby alerts" status="Optional · Test data only" />;
  const back = <Link className="pt-btn pt-btn-secondary" href="/community">Back to community</Link>;

  async function run(work: () => Promise<unknown>) {
    setBusy(true);
    setErrors({});
    try {
      await work();
      setAgreed(false);
      setCoords({ latText: "", lonText: "" });
      router.refresh();
    } catch (failure) {
      setErrors({ request: (failure as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseCoordinates(coords.latText, coords.lonText);
    const next = {
      area: area.trim() ? undefined : "Name your area.",
      location: parsed.missingError, lat: parsed.latError, lon: parsed.lonError,
      consent: agreed ? undefined : "Agree to turn alerts on.",
    };
    if (!parsed.point || next.area || next.consent) {
      setErrors(next);
      if (form.current) showFirstError(form.current);
      return;
    }
    const point = parsed.point;
    void run(() => optIn(area.trim(), point));
  }

  if (!state.signedIn) {
    return (
      <Screen header={header} action={<>
        <Link className="pt-btn pt-btn-primary" href="/pet">Log in or sign up</Link>
        {back}
      </>}>
        <p>Log in to get alerts about pets lost near your home area.</p>
      </Screen>
    );
  }

  return (
    <Screen header={header} onSubmit={submit} action={<>
      <PrimaryButton type="submit" disabled={busy}>{state.home ? "Update home area" : "Turn on alerts"}</PrimaryButton>
      {back}
    </>}>
      <div ref={form} className="pt-stack">
        {state.home ? <>
          <p role="status" style={{ margin: 0, fontWeight: 600 }}>Alerts are on for {state.home.generalArea}.</p>
          <p className="pt-data" style={{ margin: 0 }}>Stored point: {state.home.lat.toFixed(2)}, {state.home.lon.toFixed(2)} (rounded)</p>
          <SecondaryButton disabled={busy} onClick={() => void run(() => send(api.optOutNearby.method, api.optOutNearby.path))}>
            Turn off alerts
          </SecondaryButton>
        </> : <p style={{ margin: 0 }}>Alerts are off. You get none unless you turn them on.</p>}
        <AllowNotifications />
        <Link className="pt-btn pt-btn-secondary" href="/settings">Pause alerts for a while</Link>
        {errors.request && <p role="alert" className="pt-field-error">{errors.request}</p>}
        <TextField label="Home area" value={area} maxLength={80} error={errors.area}
          hint="A neighbourhood, not a street address." onChange={event => setArea(event.currentTarget.value)} />
        <LocationPicker label="Rough home location" required hint="Rounded to about 1 km before it is saved."
          latText={coords.latText} lonText={coords.lonText} onCoordsChange={setCoords}
          locationError={errors.location} latError={errors.lat} lonError={errors.lon} disabled={busy} />
        <p style={{ margin: 0 }}>
          I agree that PetTrail stores this area and rounded point to alert me about pets lost nearby. I can turn this off at any time.
        </p>
        <ChoiceChip label="I agree" selected={agreed} aria-invalid={errors.consent ? true : undefined} onClick={() => setAgreed(!agreed)} />
        {errors.consent && <span role="alert" className="pt-field-error">{errors.consent}</span>}
      </div>
    </Screen>
  );
}
