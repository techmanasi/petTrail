"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api, type ApiResponse } from "@/contracts/http";
import { DiaryEntry, FlyerHeader, Screen, SecondaryButton, TextField } from "@/ui";
import { OwnerResource, requestOwner } from "../owner-resource";
import { SearchMap, sortBySeenAt } from "./search-map";

export function OwnerHq({ petId }: { petId: string }) {
  return <OwnerResource endpoint={api.ownerHq} id={petId} title="Owner HQ">
    {data => <HqView data={data} />}
  </OwnerResource>;
}

export function HqView({ data }: { data: ApiResponse<"ownerHq"> }) {
  const { pet } = data;
  const [status, setStatus] = useState(pet.status);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const candidates = sortBySeenAt(data.candidates);
  const pending = candidates.find(c => c.sighting.decision === "pending");
  async function update(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy) return;
    const percentage = event && Number(new FormData(event.currentTarget).get("percent"));
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (percentage !== undefined) {
        await requestOwner(api.editThreshold, pet.id, { headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ falseAlertRate: percentage / 100 }) });
        setMessage("Alert threshold saved.");
      } else {
        await requestOwner(api.markFound, pet.id);
        setStatus("found");
        setMessage("Marked as found.");
      }
    } catch {
      setError("Could not save your change. Try again.");
    } finally {
      setBusy(false);
    }
  }
  return <Screen header={<FlyerHeader title={pet.name} status={`Owner HQ · ${status} · ${pet.generalArea}`} />}
    className="owner-hq" action={pending && <Link className="pt-btn pt-btn-primary" href={`/match/${pending.id}`}>Check sighting #{candidates.indexOf(pending) + 1}</Link>}>
    <h2 className="pt-heading">Search area</h2>
    <SearchMap data={data} candidates={candidates} />
    <h2 className="pt-heading">Search diary</h2>
    {candidates.length === 0 && <p>No sightings yet.</p>}
    {candidates.map(({ id, sighting }, index) => <DiaryEntry key={id} number={index + 1}
      time={new Date(sighting.seenAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
      area={sighting.generalArea} description={sighting.description || "Photo sighting"}
      status={sighting.decision === "pending" ? "waiting" : sighting.decision}
      action={sighting.decision === "pending" && <Link className="pt-btn pt-btn-secondary" href={`/match/${id}`}>Check sighting #{index + 1}</Link>} />)}
    <h2 className="pt-heading">Search settings</h2>
    <form className="pt-stack" onSubmit={update}>
      <TextField label="False alert rate (%)" name="percent" type="number" min="0" max="100" step="any" required
        defaultValue={Number((pet.falseAlertRate * 100).toPrecision(12))} hint="A higher rate allows more possible sightings to trigger alerts." />
      <SecondaryButton type="submit" disabled={busy}>Save threshold</SecondaryButton>
    </form>
    <Link className="pt-btn pt-btn-secondary" href={`/pet/${pet.id}/photos`}>Add a photo</Link>
    {status === "lost" && <SecondaryButton disabled={busy} onClick={() => update()}>Mark as found</SecondaryButton>}
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </Screen>;
}
