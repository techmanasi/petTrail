"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { AgentLogView } from "./AgentLogView";
import type { AgentLogState } from "./AgentLogView";
import { fetchDiary, logErrorMessage, sharePath } from "./log-utils";

const subscribeNoop = () => () => {};
const getOrigin = () => window.location.origin;
const getServerOrigin = () => null;

function useOrigin(): string | null {
  return useSyncExternalStore(subscribeNoop, getOrigin, getServerOrigin);
}

interface DiaryResult {
  key: string;
  state: AgentLogState;
}

export function AgentLog({ petId }: { petId: string }) {
  const [reload, setReload] = useState(0);
  const [result, setResult] = useState<DiaryResult | null>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  const origin = useOrigin();
  const requestKey = `${petId}:${reload}`;

  useEffect(() => {
    const controller = new AbortController();
    fetchDiary(petId, controller.signal).then(
      (diary) => {
        if (!controller.signal.aborted) {
          setResult({ key: requestKey, state: { status: "ready", diary } });
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setResult({ key: requestKey, state: { status: "error", message: logErrorMessage(error) } });
        }
      },
    );
    return () => controller.abort();
  }, [petId, requestKey]);

  const state: AgentLogState =
    result && result.key === requestKey ? result.state : { status: "loading" };

  const retry = useCallback(() => {
    setCopied(null);
    setReload((count) => count + 1);
  }, []);

  const copy = useCallback(() => {
    const url = `${origin ?? ""}${sharePath(petId)}`;
    if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
      setCopied(false);
      return;
    }
    navigator.clipboard.writeText(url).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  }, [origin, petId]);

  return (
    <AgentLogView
      petId={petId}
      state={state}
      origin={origin}
      copied={copied}
      onRetry={retry}
      onCopy={copy}
    />
  );
}
