"use client";

import { FlyerHeader, PhotoSlot, Screen, SecondaryButton } from "@/ui";
import type { PublicPetView } from "./share-utils";
import { sightingPath, speciesWord } from "./share-utils";
import "./share.css";

export type SharePhotoState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "error" };

export type ShareState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; pet: PublicPetView; photo: SharePhotoState };

export interface ShareViewProps {
  state: ShareState;
  onRetry?: () => void;
}

export function ShareView({ state, onRetry }: ShareViewProps) {
  const pet = state.status === "ready" ? state.pet : null;

  return (
    <Screen
      className="pt-share-screen"
      header={
        <FlyerHeader
          title={pet ? pet.name : "Lost pet"}
          status={pet ? `Lost ${speciesWord(pet.species)} · ${pet.generalArea}` : "Public share page"}
        />
      }
      action={
        pet ? (
          <a className="pt-btn pt-btn-primary pt-btn-full" href={sightingPath(pet.id)}>
            Report a sighting
          </a>
        ) : undefined
      }
    >
      {state.status === "loading" ? (
        <p className="pt-data" role="status" aria-busy="true">
          Loading lost pet…
        </p>
      ) : null}

      {state.status === "error" ? (
        <div className="pt-error-block" role="alert">
          <p className="pt-field-error">{state.message}</p>
          {onRetry ? <SecondaryButton onClick={onRetry}>Try again</SecondaryButton> : null}
        </div>
      ) : null}

      {pet && state.status === "ready" ? (
        <>
          {state.photo.status === "ready" ? (
            <PhotoSlot
              label="Photo"
              src={state.photo.url}
              alt={`${pet.name}, ${pet.publicDescription}`}
              caption={pet.generalArea}
              aspect="landscape"
            />
          ) : null}
          {state.photo.status === "loading" ? (
            <PhotoSlot label="Photo" caption="Loading photo" aspect="landscape" />
          ) : null}
          {state.photo.status === "error" ? (
            <>
              <PhotoSlot label="Photo" caption="Photo unavailable" aspect="landscape" />
              <p className="pt-data pt-share-note" role="status">
                Photo could not be loaded. The description and area are below.
              </p>
            </>
          ) : null}

          <section className="pt-stack" aria-labelledby="share-description-heading">
            <h2 id="share-description-heading" className="pt-heading">
              Description
            </h2>
            <p className={state.photo.status === "none" ? "pt-share-desc-large" : "pt-share-desc"}>
              {pet.publicDescription}
            </p>
          </section>

          <section className="pt-stack" aria-labelledby="share-area-heading">
            <h2 id="share-area-heading" className="pt-heading">
              General area
            </h2>
            <div className="pt-share-card">
              <span className="pt-data pt-share-label">Lost {speciesWord(pet.species)} · {pet.name}</span>
              <p className="pt-share-area">{pet.generalArea}</p>
            </div>
            <p className="pt-data pt-share-note">
              {pet.exactLocation
                ? "The owner chose to show where the pet was last seen. No phone number is shared."
                : "This page shows only the general area. No phone number or exact location is shared."}
            </p>
            {pet.exactLocation ? (
              <a className="pt-btn pt-btn-secondary" target="_blank" rel="noopener noreferrer"
                href={`https://www.openstreetmap.org/?mlat=${pet.exactLocation.lat}&mlon=${pet.exactLocation.lon}#map=17/${pet.exactLocation.lat}/${pet.exactLocation.lon}`}>
                Last seen: {pet.exactLocation.lat.toFixed(5)}, {pet.exactLocation.lon.toFixed(5)}
              </a>
            ) : null}
          </section>

          {pet.approvedFlyerText ? (
            <p className="pt-share-approved">{pet.approvedFlyerText}</p>
          ) : null}
        </>
      ) : null}
    </Screen>
  );
}
