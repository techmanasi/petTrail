"use client";

// U4: check a possible match. The owner's photo sits beside the sighting
// photo, with the caution note and the ownership question. The contact details
// are never shown on this screen: they stay private until the owner confirms,
// and messaging happens after confirmation from the owner HQ.
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { api, type ApiResponse } from "@/contracts/http";
import { UNSURE_REASONS, type UnsureBody } from "@/contracts/unsure";
import { ChoiceChip, FlyerHeader, PhotoSlot, PrimaryButton, Screen, SecondaryButton, TextField } from "@/ui";
import { OwnerResource, requestOwner } from "@/app/pet/owner-resource";
import { usePhotoUrl } from "../photo-url";

type ReviewData = ApiResponse<"review">;
const SAVE_FAILED = "Could not save your decision. Try again.";

export function MatchReview({ candidateId }: { candidateId: string }) {
  return (
    <OwnerResource endpoint={api.review} id={candidateId} title="Check a match">
      {data => <ReviewView data={data} />}
    </OwnerResource>
  );
}

type Phase = "form" | "confirming" | "rejecting" | "confirmed" | "rejected" | "unsure" | "saving" | "saved";

/** Confirms the match; returns the message to show when it was not saved. */
export async function confirmMatch(candidateId: string, answer: string): Promise<string | null> {
  const response = await fetch(api.confirm.path.replace(":candidateId", encodeURIComponent(candidateId)), {
    method: api.confirm.method, cache: "no-store",
    headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answer }),
  });
  if (response.ok) {
    api.confirm.response.parse(await response.json());
    return null;
  }
  const failure = await response.json().catch(() => null);
  return response.status === 403 && failure?.code === "ownership_check_failed"
    ? "That answer does not match" : SAVE_FAILED;
}

export function ReviewView({ data }: { data: ReviewData }) {
  const { pet, sighting, ownershipQuestion, method, rank, score } = data;
  const [phase, setPhase] = useState<Phase>("form");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [reason, setReason] = useState<UnsureBody["reason"] | null>(null);
  const [note, setNote] = useState("");
  const [wentBack, setWentBack] = useState(false);
  const ownerPhoto = usePhotoUrl(pet.photoIds[0] ?? null);
  const sightingPhoto = usePhotoUrl(sighting.photoIds[0] ?? null);
  const busy = phase === "confirming" || phase === "rejecting" || phase === "saving";
  const choosing = phase === "unsure" || phase === "saving";

  async function saveUnsure() {
    if (!reason) return;
    setPhase("saving");
    setError("");
    try {
      await requestOwner(api.unsure, data.id, { headers: { "Content-Type": "application/json" },
        body: JSON.stringify(reason === "other" ? { reason, note: note.trim() } : { reason }) });
      setPhase("saved");
    } catch {
      setPhase("unsure");
      setError(SAVE_FAILED);
    }
  }

  async function decide(kind: "confirm" | "reject", event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault();
    if (busy || choosing) return;
    setPhase(kind === "confirm" ? "confirming" : "rejecting");
    setError("");
    try {
      if (kind === "confirm") {
        const failure = await confirmMatch(data.id, answer);
        if (failure) {
          setPhase("form");
          setError(failure);
          return;
        }
        setPhase("confirmed");
      } else {
        await requestOwner(api.reject, data.id);
        setPhase("rejected");
      }
    } catch {
      setPhase("form");
      setError(SAVE_FAILED);
    }
  }

  if (phase === "confirmed") {
    return (
      <Screen
        header={<FlyerHeader title={`Yes, that is ${pet.name}`} status={`Confirmed sighting · ${sighting.generalArea}`} />}
        action={<Link className="pt-btn pt-btn-primary" href={`/pet/${pet.id}`}>Back to {pet.name}’s lost report</Link>}
      >
        <p role="status">Confirmed. The search area now centres on this sighting, and this sighting appears on your map.</p>
        <p className="pt-data">Message the reporter from your HQ to arrange the handover.</p>
      </Screen>
    );
  }

  if (phase === "rejected") {
    return (
      <Screen
        header={<FlyerHeader title="Not my cat" tone="ink" status="Sighting stays unlisted" />}
        action={<Link className="pt-btn pt-btn-primary" href={`/pet/${pet.id}`}>Back to {pet.name}’s lost report</Link>}
      >
        <p role="status">Rejected. This sighting stays unlisted and your search area is unchanged.</p>
      </Screen>
    );
  }

  if (phase === "saved") {
    return (
      <Screen
        header={<FlyerHeader title="Not sure" tone="ink" status="Sighting stays open" />}
        action={<Link className="pt-btn pt-btn-primary" href={`/pet/${pet.id}`}>Back to {pet.name}’s lost report</Link>}
      >
        <p role="status">Saved. Nothing has changed on your map, and you can check this sighting again later.</p>
      </Screen>
    );
  }

  const similarity = Math.round(score * 100);
  const ownerCaption = pet.photoIds.length === 0 ? "No photo added"
    : ownerPhoto.failed ? "Photo unavailable"
    : pet.photoIds.length > 1 ? `Your record of ${pet.name} · ${pet.photoIds.length} photos`
    : `Your record of ${pet.name}`;
  const sightingCaption = sighting.photoIds.length === 0 ? "No photo added"
    : sightingPhoto.failed ? "Photo unavailable"
    : sighting.photoIds.length > 1 ? `Sighting report · ${sighting.photoIds.length} photos`
    : "Sighting report";
  return (
    <Screen
      header={
        <FlyerHeader
          title={`Is this ${pet.name}?`}
          tone="ink"
          status={`Possible match, not certain · ${method === "photo" ? "Photo check" : "Description check"} · rank ${rank}`}
        />
      }
      action={choosing ? (
        <>
          <PrimaryButton type="button" disabled={busy || !reason || (reason === "other" && !note.trim())} onClick={() => void saveUnsure()}>
            {phase === "saving" ? "Saving…" : "Save as not sure"}
          </PrimaryButton>
          <SecondaryButton type="button" disabled={busy} onClick={() => { setWentBack(true); setPhase("form"); }}>Go back</SecondaryButton>
        </>
      ) : (
        <>
          <PrimaryButton type="submit" disabled={busy || answer.trim().length === 0}>
            {phase === "confirming" ? "Confirming…" : `Yes, that's ${pet.name}`}
          </PrimaryButton>
          <SecondaryButton type="button" disabled={busy} onClick={() => void decide("reject")}>
            {phase === "rejecting" ? "Rejecting…" : "Not my cat"}
          </SecondaryButton>
          <SecondaryButton type="button" disabled={busy} autoFocus={wentBack} onClick={() => setPhase("unsure")}>Not sure</SecondaryButton>
        </>
      )}
      onSubmit={event => void decide("confirm", event)}
    >
      <Link className="pt-btn pt-btn-secondary" href={`/pet/${pet.id}`}>Back to {pet.name}’s lost report</Link>
      <p className="pt-data" role="note">
        Possible match, not certain. Photos and descriptions can look alike. Look carefully before you answer.
      </p>
      <div className="pt-grid-2">
        <PhotoSlot
          label="Owner photo"
          src={ownerPhoto.url}
          alt={ownerPhoto.url ? `Your photo of ${pet.name}` : undefined}
          caption={ownerCaption}
        />
        <PhotoSlot
          label="Sighting photo"
          src={sightingPhoto.url}
          alt={sightingPhoto.url ? "Photo from the sighting report" : undefined}
          caption={sightingCaption}
        />
      </div>
      <p className="pt-data">
        {similarity}% similar · possible match · seen near {sighting.generalArea} at{" "}
        {new Date(sighting.seenAt).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
      </p>
      {sighting.decision !== "confirmed" && (
        <p className="pt-data">
          {sighting.location.lat.toFixed(2)}, {sighting.location.lon.toFixed(2)} · point rounded until you confirm
        </p>
      )}
      {choosing && (
        <section className="pt-stack" aria-labelledby="unsure-heading">
          <h2 id="unsure-heading" className="pt-heading">Why are you not sure?</h2>
          <div className="pt-row" role="group" aria-labelledby="unsure-heading" style={{ flexWrap: "wrap" }}>
            {(Object.keys(UNSURE_REASONS) as UnsureBody["reason"][]).map(key => (
              <ChoiceChip key={key} autoFocus={key === "image"} label={UNSURE_REASONS[key]} selected={reason === key} disabled={busy} onClick={() => setReason(key)} />
            ))}
          </div>
          {reason === "other" && <TextField label="Your reason" name="unsureNote" value={note} maxLength={200} disabled={busy}
            onChange={event => setNote(event.currentTarget.value)} />}
        </section>
      )}
      {!choosing && <>
        <h2 className="pt-heading">Ownership question</h2>
        <p>{ownershipQuestion}</p>
        <TextField
          label="Your answer"
          name="answer"
          value={answer}
          onChange={event => setAnswer(event.currentTarget.value)}
          multiline
          required
          disabled={busy}
          hint="Answer the question in your own words. It is saved with the confirmation."
        />
      </>}
      <p className="pt-data" role="status">The reporter&apos;s contact details stay private until you confirm.</p>
      {error && <p role="alert">{error}</p>}
    </Screen>
  );
}
