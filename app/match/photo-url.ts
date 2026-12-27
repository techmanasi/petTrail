"use client";

// U4: loads a photo through the real readPhoto route (binary response, owner
// session cookie) and turns it into an object URL for a PhotoSlot. The URL is
// revoked when the photo changes or the component unmounts.
import { useEffect, useState } from "react";
import { api } from "@/contracts/http";

export function photoPath(photoId: string): string {
  return api.readPhoto.path.replace(/:\w+/, encodeURIComponent(photoId));
}

export function usePhotoUrl(photoId: string | null): { url: string | null; failed: boolean } {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!photoId) return;
    const controller = new AbortController();
    let objectUrl: string | undefined;
    fetch(photoPath(photoId), { signal: controller.signal, cache: "no-store" })
      .then(async response => {
        if (!response.ok) throw new Error(String(response.status));
        objectUrl = URL.createObjectURL(await response.blob());
        if (!controller.signal.aborted) setUrl(objectUrl);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photoId]);

  return { url, failed };
}
