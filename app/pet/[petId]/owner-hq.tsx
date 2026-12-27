"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, type FormEvent } from "react";
import { api, type ApiResponse } from "@/contracts/http";
import { DiaryEntry, FlyerHeader, PrimaryButton, Screen, SecondaryButton, TextField } from "@/ui";
import { AllowNotifications } from "@/app/_components/AllowNotifications";
import { CheckboxRow } from "@/app/_components/CheckboxRow";
import { LOCATION_WARNING } from "@/app/_components/locationWarning";
import { OwnerResource, requestOwner } from "../owner-resource";
import { OwnerMessages } from "./owner-messages";
import { SearchMap, sortBySeenAt } from "./search-map";

export function OwnerHq({ petId }: { petId: string }) {
  return <OwnerResource endpoint={api.ownerHq} id={petId} title="Owner HQ">
    {data => <HqView data={data} />}
  </OwnerResource>;
}

export function HqView({ data }: { data: ApiResponse<"ownerHq"> }) {
  const { pet } = data;
  const router = useRouter();
  const [status, setStatus] = useState(pet.status);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [confirmingFound, setConfirmingFound] = useState(false);
  const [confirmingRemove, setConfirmingRemove] = useState(false);
  const [sharing, setSharing] = useState(Boolean(data.shareLocation));
  const [confirmingShare, setConfirmingShare] = useState(false);
  const [rateError, setRateError] = useState("");
  const [descriptionAlerts, setDescriptionAlerts] = useState(Boolean(data.alertDescriptionOnly));
  // Which button opened the panel just cancelled, so keyboard focus returns to it.
  const [cancelled, setCancelled] = useState<"share" | "found" | "remove" | null>(null);
  const lost = status === "lost";
  const reunited = status === "reunited" || status === "found";
  const candidates = sortBySeenAt(data.candidates);
  // The map follows a reunion marked on this screen; memoised so it only redraws then.
  const mapData = useMemo(() => status === data.pet.status ? data : { ...data, pet: { ...data.pet, status } }, [data, status]);
  const open = candidates.filter(c => c.sighting.decision === "pending");
  // A sighting the owner has not looked at comes before one marked "Not sure".
  const pending = reunited ? undefined : open.find(c => !c.unsureReason) ?? open[0];
  async function update(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy) return;
    const rate = event && String(new FormData(event.currentTarget).get("percent")).trim();
    const percentage = event && Number(rate);
    if (percentage !== undefined && !(rate && percentage >= 0 && percentage <= 100)) {
      setRateError("Enter a number from 0 to 100.");
      return;
    }
    setRateError("");
    setBusy(true);
    setError("");
    setMessage("");
    try {
      if (percentage !== undefined) {
        await requestOwner(api.editThreshold, pet.id, { headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ falseAlertRate: (100 - percentage) / 100 }) });
        setMessage("Alert threshold saved.");
      } else {
        await requestOwner(api.markFound, pet.id);
        setStatus("reunited");
        setConfirmingFound(false);
      }
    } catch {
      setError("Could not save your change. Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function share(shareLocation: boolean) {
    setBusy(true);
    setError("");
    try {
      await requestOwner(api.setShareLocation, pet.id, { headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareLocation }) });
      setSharing(shareLocation);
      setConfirmingShare(false);
    } catch {
      setError("Could not save your change. Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function alertOnDescriptions(alertDescriptionOnly: boolean) {
    setBusy(true);
    setError("");
    setMessage("");
    // Tick at once; put it back if the server does not accept the change.
    setDescriptionAlerts(alertDescriptionOnly);
    try {
      await requestOwner(api.setDescriptionAlerts, pet.id, { headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ alertDescriptionOnly }) });
      setMessage(alertDescriptionOnly ? "Alerts without a photo are on." : "Alerts without a photo are off.");
    } catch {
      setDescriptionAlerts(!alertDescriptionOnly);
      setError("Could not save your change. Try again.");
    } finally {
      setBusy(false);
    }
  }
  async function remove() {
    setBusy(true);
    setError("");
    try {
      await requestOwner(api.deletePet, pet.id);
      router.push("/pet");
    } catch {
      setError("Could not remove the listing. Try again.");
      setBusy(false);
    }
  }
  return <Screen header={<FlyerHeader title={pet.name} status={`Owner HQ · ${status} · ${pet.generalArea}`} />}
    className="owner-hq" action={pending && <Link className="pt-btn pt-btn-primary" href={`/match/${pending.id}`}>Check sighting #{candidates.indexOf(pending) + 1}</Link>}>
    {reunited && <section className="pt-stack" role="status" style={{ border: "var(--border-width) solid var(--ink)", backgroundColor: "var(--flyer)", padding: "12px" }}>
      <h2 className="pt-heading">Reunited</h2>
      <p style={{ margin: 0, fontWeight: 600 }}>{pet.name} is marked as found. The public share page and flyer are closed.</p>
    </section>}
    {lost && <AllowNotifications />}
    <h2 className="pt-heading">Search area</h2>
    <SearchMap data={mapData} candidates={candidates} />
    <h2 className="pt-heading">Search diary</h2>
    {candidates.length === 0 && <p>No sightings yet.</p>}
    {candidates.map(({ id, sighting, unsureReason }, index) => <DiaryEntry key={id} number={index + 1}
      time={new Date(sighting.seenAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
      area={sighting.generalArea} description={sighting.description || "Photo sighting"}
      status={sighting.decision === "pending" ? "waiting" : sighting.decision}
      statusLabel={sighting.decision !== "pending" ? undefined : reunited ? "Not checked" : unsureReason ? `Not sure: ${unsureReason}` : undefined}
      action={!reunited && sighting.decision === "pending" && <Link className="pt-btn pt-btn-secondary" href={`/match/${id}`}>Check sighting #{index + 1}</Link>} />)}
    <OwnerMessages sightingIds={candidates.map(c => c.sighting.id)} />
    <h2 className="pt-heading">Share</h2>
    <Link className="pt-btn pt-btn-secondary" href={`/log/${pet.id}`}>Agent log and share</Link>
    {lost && <>
      <Link className="pt-btn pt-btn-secondary" href={`/share/${pet.id}`}>Share page</Link>
      <Link className="pt-btn pt-btn-secondary" href={`/flyer/${pet.id}`}>Printable flyer</Link>
      {sharing && <>
        <p role="status" style={{ margin: 0, fontWeight: 600 }}>Your location is visible in the lost pet announcement.</p>
        <SecondaryButton disabled={busy} onClick={() => void share(false)}>Hide exact location</SecondaryButton>
      </>}
      {!sharing && !confirmingShare && <SecondaryButton disabled={busy} autoFocus={cancelled === "share"} onClick={() => setConfirmingShare(true)}>Show exact location</SecondaryButton>}
      {!sharing && confirmingShare && <section className="pt-stack" aria-label="Confirm location sharing" style={{ border: "var(--border-width) solid var(--ink)", backgroundColor: "var(--flyer)", padding: "12px" }}>
        <p role="alert" style={{ margin: 0, fontWeight: 600 }}>{LOCATION_WARNING}.</p>
        <PrimaryButton disabled={busy} onClick={() => void share(true)}>Yes, show it</PrimaryButton>
        <SecondaryButton autoFocus disabled={busy} onClick={() => { setCancelled("share"); setConfirmingShare(false); }}>Keep it hidden</SecondaryButton>
      </section>}
    </>}
    <h2 className="pt-heading">Search settings</h2>
    <CheckboxRow id="alert-description-only" checked={descriptionAlerts} label="Alert me even without a photo"
      detail="Also alerts you to possible sightings compared by words alone. Many may be the wrong animal."
      onChange={next => { if (!busy) void alertOnDescriptions(next); }} />
    <form className="pt-stack" onSubmit={update} noValidate>
      <TextField label="Similarity alert threshold (%)" name="percent" type="number" min="0" max="100" step="any" required error={rateError || undefined}
        defaultValue={Number(((1 - pet.falseAlertRate) * 100).toPrecision(12))} hint="Alerts you about photos more similar than this. Lower it to hear about more sightings." />
      <SecondaryButton type="submit" disabled={busy}>Save threshold</SecondaryButton>
    </form>
    <Link className="pt-btn pt-btn-secondary" href={`/pet/${pet.id}/photos`}>Add a photo</Link>
    {lost && !confirmingFound && <SecondaryButton disabled={busy} autoFocus={cancelled === "found"} onClick={() => setConfirmingFound(true)}>Mark as found</SecondaryButton>}
    {lost && confirmingFound && <section className="pt-stack" aria-label="Confirm found" style={{ border: "var(--border-width) solid var(--ink)", backgroundColor: "var(--field)", padding: "12px" }}>
      <p style={{ margin: 0, fontWeight: 600 }}>Is {pet.name} home? This closes the search, the share page and the flyer.</p>
      <PrimaryButton disabled={busy} onClick={() => update()}>Yes, {pet.name} is home</PrimaryButton>
      <SecondaryButton autoFocus disabled={busy} onClick={() => { setCancelled("found"); setConfirmingFound(false); }}>Keep searching</SecondaryButton>
    </section>}
    {!confirmingRemove && <SecondaryButton disabled={busy} autoFocus={cancelled === "remove"} onClick={() => setConfirmingRemove(true)}>Remove listing</SecondaryButton>}
    {confirmingRemove && <section className="pt-stack" aria-label="Confirm removal" style={{ border: "var(--border-width) solid var(--ink)", backgroundColor: "var(--field)", padding: "12px" }}>
      <p style={{ margin: 0, fontWeight: 600 }}>Remove {pet.name}’s listing? It leaves your pets, the share page and matching. You cannot undo this.</p>
      <PrimaryButton disabled={busy} onClick={() => void remove()}>Yes, remove listing</PrimaryButton>
      <SecondaryButton autoFocus disabled={busy} onClick={() => { setCancelled("remove"); setConfirmingRemove(false); }}>Keep listing</SecondaryButton>
    </section>}
    <Link className="pt-btn pt-btn-secondary" href="/pet">All my pets</Link>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert">{error}</p>}
  </Screen>;
}
