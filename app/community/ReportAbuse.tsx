"use client";

import { useState } from "react";
import { api } from "@/contracts/http";
import { PrimaryButton, SecondaryButton, TextField } from "@/ui";
import { send } from "./client";

export type AbuseTarget = { kind: "pet" | "sighting" | "message"; id: string };

export function ReportAbuse({ target, label = "Report abuse", startOpen = false }: {
  target: AbuseTarget; label?: string; startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (!reason.trim()) {
      setError("Say what is wrong.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await send(api.reportAbuse.method, api.reportAbuse.path, { target, reason: reason.trim() });
      setDone(true);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (done) return <p role="status">Report sent. Thank you.</p>;
  if (!open) return <SecondaryButton onClick={() => setOpen(true)}>{label}</SecondaryButton>;
  return (
    <div className="pt-stack">
      <TextField multiline label="What is wrong?" value={reason} maxLength={500} error={error || undefined}
        hint="Test data only. No names or phone numbers." onChange={event => setReason(event.currentTarget.value)} />
      <PrimaryButton disabled={busy} onClick={() => void submit()}>Send report</PrimaryButton>
      {!startOpen && <SecondaryButton onClick={() => { setOpen(false); setError(""); }}>Cancel</SecondaryButton>}
    </div>
  );
}
