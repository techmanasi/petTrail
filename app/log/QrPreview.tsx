"use client";

import { useEffect, useState } from "react";
import { createQrDataUrl } from "./qr";

type QrState =
  | { status: "loading" }
  | { status: "ready"; src: string }
  | { status: "error" };

interface QrResult {
  value: string;
  src?: string;
  error?: boolean;
}

export interface QrPreviewProps {
  value: string | null;
  alt: string;
}

export function QrPreview({ value, alt }: QrPreviewProps) {
  const [result, setResult] = useState<QrResult | null>(null);

  useEffect(() => {
    if (!value) return;
    let cancelled = false;
    createQrDataUrl(value).then(
      (src) => {
        if (!cancelled) setResult({ value, src });
      },
      () => {
        if (!cancelled) setResult({ value, error: true });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [value]);

  let state: QrState = { status: "loading" };
  if (value && result?.value === value) {
    state = result.src ? { status: "ready", src: result.src } : { status: "error" };
  }

  if (state.status === "ready") {
    return (
      <figure className="pt-qr">
        <span className="pt-qr-frame">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="pt-qr-img" src={state.src} alt={alt} width={180} height={180} />
        </span>
        <figcaption className="pt-data">Scan to report a sighting</figcaption>
      </figure>
    );
  }

  if (state.status === "error") {
    return (
      <p className="pt-field-error" role="alert">
        QR code could not be generated. Select the share link below and copy it instead.
      </p>
    );
  }

  return (
    <div className="pt-qr" role="status" aria-busy="true">
      <span className="pt-qr-placeholder">
        <span className="pt-data">Preparing QR preview…</span>
      </span>
    </div>
  );
}
