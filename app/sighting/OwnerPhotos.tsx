"use client";

import { useRef, useState } from "react";
import { SecondaryButton } from "@/ui";

/** The owner's photos of the lost pet, small; tap one to compare it at full width. */
export function OwnerPhotos({ petName, photoIds }: { petName: string; photoIds: string[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  if (photoIds.length === 0) return null;
  const src = (id: string) => `/api/intake/photos/${encodeURIComponent(id)}`;
  return (
    <div className="pt-stack" style={{ gap: "6px" }}>
      <span className="pt-data">Owner’s photos. Tap one to compare.</span>
      <div className="pt-row" style={{ flexWrap: "wrap" }}>
        {photoIds.map((id, index) => (
          <button key={id} type="button" aria-expanded={open === id} aria-label={`Photo ${index + 1} of ${petName}`}
            onClick={event => { opener.current = event.currentTarget; setOpen(open === id ? null : id); }}
            style={{ padding: 0, width: "72px", height: "72px", border: "var(--border-width) solid var(--ink)", cursor: "pointer" }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src(id)} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          </button>
        ))}
      </div>
      {open && <>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src(open)} alt={`${petName}, photo from the owner`} style={{ width: "100%", border: "var(--border-width) solid var(--ink)" }} />
        <SecondaryButton onClick={() => { setOpen(null); opener.current?.focus(); }}>Close photo</SecondaryButton>
      </>}
    </div>
  );
}
