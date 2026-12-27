"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { FlyerHeader, PrimaryButton, Screen, SecondaryButton } from "@/ui";
import { FlyerSheet } from "./FlyerSheet";
import type { PublicPetView } from "./flyer-utils";
import { fetchPublicPet, flyerErrorMessage, sightingUrl } from "./flyer-utils";
import { createQrDataUrl } from "./qr";
import "./flyer.css";

type FlyerLoadState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; pet: PublicPetView };

type PhotoState =
  | { status: "none" }
  | { status: "loading" }
  | { status: "ready"; url: string }
  | { status: "error" };

type QrState =
  | { status: "loading" }
  | { status: "ready"; src: string }
  | { status: "error" };

interface PetResult {
  key: string;
  state: FlyerLoadState;
}

interface PhotoResult {
  key: string;
  url?: string;
  error?: boolean;
}

interface QrResult {
  value: string;
  src?: string;
  error?: boolean;
}

const subscribeNoop = () => () => {};
const getOrigin = () => window.location.origin;
const getServerOrigin = () => null;

function useOrigin(): string | null {
  return useSyncExternalStore(subscribeNoop, getOrigin, getServerOrigin);
}

export function FlyerScreen({ petId }: { petId: string }) {
  const [reload, setReload] = useState(0);
  const [petResult, setPetResult] = useState<PetResult | null>(null);
  const [photoResult, setPhotoResult] = useState<PhotoResult | null>(null);
  const [qrResult, setQrResult] = useState<QrResult | null>(null);
  const origin = useOrigin();
  const requestKey = `${petId}:${reload}`;

  useEffect(() => {
    const controller = new AbortController();
    fetchPublicPet(petId, controller.signal).then(
      (pet) => {
        if (!controller.signal.aborted) {
          setPetResult({ key: requestKey, state: { status: "ready", pet } });
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setPetResult({ key: requestKey, state: { status: "error", message: flyerErrorMessage(error) } });
        }
      },
    );
    return () => controller.abort();
  }, [petId, requestKey]);

  const state: FlyerLoadState =
    petResult && petResult.key === requestKey ? petResult.state : { status: "loading" };
  const pet = state.status === "ready" ? state.pet : null;
  const photoId = pet?.photoIds[0];
  const photoKey = photoId ? `${photoId}:${requestKey}` : null;

  useEffect(() => {
    if (!photoId || !photoKey) return;
    let cancelled = false;
    let objectUrl: string | null = null;
    fetch(`/api/intake/photos/${encodeURIComponent(photoId)}`)
      .then((response) => {
        if (!response.ok) throw new Error("Photo request failed");
        return response.blob();
      })
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setPhotoResult({ key: photoKey, url: objectUrl });
      })
      .catch(() => {
        if (!cancelled) setPhotoResult({ key: photoKey, error: true });
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photoId, photoKey]);

  let photo: PhotoState = { status: "none" };
  if (photoId) {
    if (photoResult && photoResult.key === photoKey) {
      photo = photoResult.url ? { status: "ready", url: photoResult.url } : { status: "error" };
    } else {
      photo = { status: "loading" };
    }
  }

  const qrValue = pet && origin ? sightingUrl(origin, pet.id) : null;

  useEffect(() => {
    if (!qrValue) return;
    let cancelled = false;
    createQrDataUrl(qrValue).then(
      (src) => {
        if (!cancelled) setQrResult({ value: qrValue, src });
      },
      () => {
        if (!cancelled) setQrResult({ value: qrValue, error: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [qrValue]);

  let qr: QrState = { status: "loading" };
  if (qrValue && qrResult?.value === qrValue) {
    qr = qrResult.src ? { status: "ready", src: qrResult.src } : { status: "error" };
  }

  const retry = useCallback(() => setReload((count) => count + 1), []);

  const printReady = Boolean(pet) && photo.status !== "loading" && qr.status === "ready";
  const photoSrc = photo.status === "ready" ? photo.url : null;

  return (
    <Screen
      className="pt-flyer-screen"
      header={
        <FlyerHeader
          title="Printable flyer"
          status={pet ? `${pet.name} · A4 sheet · four flyers` : "A4 sheet of four cut-out flyers"}
        />
      }
      action={
        <>
        {pet ? (
          <>
            <PrimaryButton fullWidth onClick={() => window.print()} disabled={!printReady}>
              Print A4 flyer
            </PrimaryButton>
            <p className="pt-data pt-flyer-note pt-no-print">
              {printReady ? "Use A4 paper, 100% scale, no margins." : "Preparing the print sheet…"}
            </p>
          </>
        ) : null}
          <a className="pt-btn pt-btn-secondary pt-btn-full" href={`/pet/${petId}`}>
            Back to Owner HQ
          </a>
        </>
      }
    >
      {state.status === "loading" ? (
        <p className="pt-data" role="status" aria-busy="true">
          Loading flyer…
        </p>
      ) : null}

      {state.status === "error" ? (
        <div className="pt-error-block" role="alert">
          <p className="pt-field-error">{state.message}</p>
          <SecondaryButton onClick={retry}>Try again</SecondaryButton>
        </div>
      ) : null}

      {pet ? (
        <>
          <p className="pt-data pt-flyer-note pt-no-print">
            Four cut-out flyers on one A4 sheet. Each QR code opens the sighting form for {pet.name}.
            {" "}
            {pet.exactLocation ? "Prints the exact location you chose to show, with no phone number." : "Prints the general area only, with no phone number or exact location."}
          </p>
          {photo.status === "loading" ? (
            <p className="pt-data pt-flyer-note pt-no-print" role="status">
              Loading photo for the flyer…
            </p>
          ) : null}
          {photo.status === "error" ? (
            <p className="pt-data pt-flyer-note pt-no-print" role="status">
              Photo could not be loaded, so the description is shown in large type.
            </p>
          ) : null}
          <FlyerSheet
            pet={pet}
            photoSrc={photoSrc}
            qrSrc={qr.status === "ready" ? qr.src : null}
            qrState={qr.status}
          />
        </>
      ) : null}
    </Screen>
  );
}
