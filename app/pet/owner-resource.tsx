"use client";

import { useEffect, useState, type ReactNode } from "react";
import type { ZodType } from "zod";
import { FlyerHeader, Screen, SecondaryButton } from "@/ui";

type Endpoint<T> = { method: string; path: string; response: ZodType<T> };

export async function requestOwner<T>(endpoint: Endpoint<T>, id: string, options: RequestInit = {}) {
  const path = endpoint.path.replace(/:\w+/, encodeURIComponent(id));
  const response = await fetch(path, { ...options, method: endpoint.method, cache: "no-store" });
  if (!response.ok) throw new Error(String(response.status));
  return endpoint.response.parse(await response.json());
}

export function OwnerResource<T>({ endpoint, id, title, children }: {
  endpoint: Endpoint<T>; id: string; title: string; children: (value: T) => ReactNode;
}) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ value: T } | { error: string }>();
  useEffect(() => {
    const controller = new AbortController();
    requestOwner(endpoint, id, { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setResult({ value });
    }).catch((error: Error) => {
      if (controller.signal.aborted) return;
      const message = error.message === "404" ? "This record is unavailable." :
        ["401", "403"].includes(error.message) ? "Sign in with the owner account to view this record." :
          "Could not load this record.";
      setResult({ error: message });
    });
    return () => controller.abort();
  }, [endpoint, id, attempt]);
  if (result && "value" in result) return children(result.value);
  return <Screen header={<FlyerHeader title={title} />}>
    {result ? <><p role="alert">{result.error}</p><SecondaryButton onClick={() => {
      setResult(undefined);
      setAttempt(n => n + 1);
    }}>Try again</SecondaryButton></> : <p role="status">Loading…</p>}
  </Screen>;
}
