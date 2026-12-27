"use client";

import { useCallback, useEffect, useState } from "react";
import { ShareView } from "./ShareView";
import type { SharePhotoState, ShareState } from "./ShareView";
import { fetchPublicPet, shareErrorMessage } from "./share-utils";

interface PetResult {
  key: string;
  state: ShareState;
}

interface PhotoResult {
  key: string;
  url?: string;
  error?: boolean;
}

export function SharePet({ petId }: { petId: string }) {
  const [reload, setReload] = useState(0);
  const [petResult, setPetResult] = useState<PetResult | null>(null);
  const [photoResult, setPhotoResult] = useState<PhotoResult | null>(null);
  const requestKey = `${petId}:${reload}`;

  useEffect(() => {
    const controller = new AbortController();
    fetchPublicPet(petId, controller.signal).then(
      (pet) => {
        if (!controller.signal.aborted) {
          setPetResult({ key: requestKey, state: { status: "ready", pet, photo: { status: "none" } } });
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setPetResult({ key: requestKey, state: { status: "error", message: shareErrorMessage(error) } });
        }
      },
    );
    return () => controller.abort();
  }, [petId, requestKey]);

  const state: ShareState =
    petResult && petResult.key === requestKey ? petResult.state : { status: "loading" };
  const photoId = state.status === "ready" ? state.pet.photoIds[0] : undefined;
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

  let photo: SharePhotoState = { status: "none" };
  if (photoId) {
    if (photoResult && photoResult.key === photoKey) {
      photo = photoResult.url ? { status: "ready", url: photoResult.url } : { status: "error" };
    } else {
      photo = { status: "loading" };
    }
  }

  const retry = useCallback(() => setReload((count) => count + 1), []);

  const viewState: ShareState =
    state.status === "ready" ? { status: "ready", pet: state.pet, photo } : state;

  return <ShareView state={viewState} onRetry={retry} />;
}
