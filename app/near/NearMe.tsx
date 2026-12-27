"use client";

import Link from "next/link";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { LocationPicker } from "@/app/_components/LocationPicker";
import { parseCoordinates } from "@/app/_components/locationHelpers";
import { api, type ApiResponse } from "@/contracts/http";
import { FlyerHeader, PrimaryButton, Screen, SecondaryButton } from "@/ui";

type Found = ApiResponse<"nearMe">[number];
type Home = { generalArea: string; lat: number; lon: number } | null;
type Result = { status: "none" | "loading" | "error" } | { status: "ready"; found: Found[] };

const when = (value: string) => new Date(value).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function FoundCard({ found: { pet, lastSeenAt, lostNear, sightings } }: { found: Found }) {
  const heading = `near-${pet.id}`;
  return (
    <article className="pt-stack" aria-labelledby={heading} style={{ border: "var(--border-width) solid var(--ink)", backgroundColor: "var(--field)", padding: "12px" }}>
      <h2 id={heading} className="pt-heading">{pet.name}</h2>
      {pet.photoIds[0] && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/api/intake/photos/${encodeURIComponent(pet.photoIds[0])}`} alt={`${pet.name}, photo from the owner`}
          style={{ width: "100%", aspectRatio: "4 / 3", objectFit: "cover", border: "var(--border-width) solid var(--ink)" }} />
      )}
      <p style={{ margin: 0 }}>{pet.publicDescription}</p>
      <p className="pt-data" style={{ margin: 0 }}>
        Lost {pet.species === "other" ? "pet" : pet.species} · last seen near {pet.generalArea}, {when(lastSeenAt)}{lostNear ? " · close to you" : ""}
      </p>
      {sightings.map((sighting, index) => (
        <p key={index} style={{ margin: 0, fontWeight: 600, padding: "8px", backgroundColor: "var(--flyer)", border: `var(--border-width) ${sighting.confirmed ? "solid" : "dashed"} var(--ink)` }}>
          {sighting.confirmed ? "Confirmed sighting" : "Possible sighting, not confirmed"}: {sighting.generalArea ?? "close to you"}, {when(sighting.seenAt)}
        </p>
      ))}
      <Link className="pt-btn pt-btn-primary" href={`/sighting?petId=${pet.id}`}>I saw {pet.name}</Link>
      <Link className="pt-btn pt-btn-secondary" href={`/share/${pet.id}`}>View {pet.name}’s report</Link>
    </article>
  );
}

export function NearMe({ home }: { home: Home }) {
  const [coords, setCoords] = useState({ latText: "", lonText: "" });
  const [picking, setPicking] = useState(!home);
  const [result, setResult] = useState<Result>({ status: home ? "loading" : "none" });
  const [errors, setErrors] = useState<{ location?: string; lat?: string; lon?: string }>({});

  const search = useCallback(async (center: { lat: number; lon: number }, generalArea?: string) => {
    try {
      // Only a point rounded to about 1 km leaves the device.
      const rounded = { lat: Number(center.lat.toFixed(2)), lon: Number(center.lon.toFixed(2)) };
      const response = await fetch(api.nearMe.path, { method: api.nearMe.method, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ center: rounded, ...(generalArea ? { generalArea } : {}) }) });
      if (!response.ok) throw new Error(String(response.status));
      setResult({ status: "ready", found: api.nearMe.response.parse(await response.json()) });
      setPicking(false);
    } catch {
      setResult({ status: "error" });
    }
  }, []);

  useEffect(() => {
    // Someone who opted in to nearby alerts sees their area straight away.
    // eslint-disable-next-line react-hooks/set-state-in-effect -- state changes only after the request answers
    if (home) void search(home, home.generalArea);
  }, [home, search]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = parseCoordinates(coords.latText, coords.lonText);
    setErrors({ location: parsed.missingError, lat: parsed.latError, lon: parsed.lonError });
    if (!parsed.point) return;
    setResult({ status: "loading" });
    void search(parsed.point);
  }

  return (
    <Screen header={<FlyerHeader title="Lost near me" status="Within about 5 km · Test data only" />} onSubmit={submit}
      action={picking ? <PrimaryButton type="submit" disabled={result.status === "loading"}>Show pets near here</PrimaryButton> : undefined}>
      {picking
        ? <LocationPicker label="Where are you?" required hint="Rounded to about 1 km. It is not saved."
            latText={coords.latText} lonText={coords.lonText} onCoordsChange={setCoords}
            locationError={errors.location} latError={errors.lat} lonError={errors.lon} disabled={result.status === "loading"} />
        : <SecondaryButton onClick={() => setPicking(true)}>Change area</SecondaryButton>}
      {result.status === "loading" && <p role="status">Looking…</p>}
      {result.status === "error" && <p role="alert">Could not load pets near you. Try again.</p>}
      {result.status === "ready" && <>
        <p role="status" style={{ margin: 0, fontWeight: 600 }}>
          {result.found.length === 0 ? "No lost pets or sightings near this area." : `${result.found.length === 1 ? "1 pet" : `${result.found.length} pets`} lost or sighted near this area.`}
        </p>
        {result.found.map(found => <FoundCard key={found.pet.id} found={found} />)}
      </>}
      {!home && <Link className="pt-btn pt-btn-secondary" href="/community/nearby">Get alerts for my area</Link>}
    </Screen>
  );
}
