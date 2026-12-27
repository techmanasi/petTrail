"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { api, type ApiResponse } from "@/contracts/http";
import { FlyerHeader, MessageBubble, PrimaryButton, Screen, SecondaryButton, TextField } from "@/ui";
import { send } from "./client";
import { ReportAbuse } from "./ReportAbuse";

export type Entry = ApiResponse<"directory">[number];
export type DirectoryState = { status: "loading" } | { status: "error" } | { status: "ready"; entries: Entry[] };
type Thread = ApiResponse<"readThread">;

const KINDS: Record<Entry["kind"], string> = { volunteer: "Volunteer", clinic: "Clinic", shelter: "Shelter" };

function EntryCard({ entry, signedIn }: { entry: Entry; signedIn: boolean }) {
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);
  const [thread, setThread] = useState<Thread | null>(null);

  async function submit() {
    if (!body.trim()) {
      setError("Write a message first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const path = api.contactDirectory.path.replace(":id", encodeURIComponent(entry.id));
      const { threadId } = api.contactDirectory.response.parse(
        await send(api.contactDirectory.method, path, { body: body.trim() }));
      setBody("");
      setSent(true);
      // The message is stored; a failed re-read must not invite a second send.
      try {
        setThread(api.readThread.response.parse(
          await send("GET", api.readThread.path.replace(":threadId", encodeURIComponent(threadId)))));
      } catch {
        setThread(null);
      }
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="pt-stack" aria-labelledby={`entry-${entry.id}`}
      style={{ borderBottom: "1px solid var(--rule)", paddingBottom: "16px" }}>
      <p className="pt-data" style={{ margin: 0 }}>{KINDS[entry.kind]} · {entry.generalArea}</p>
      <h2 id={`entry-${entry.id}`} className="pt-heading">{entry.label}</h2>
      {!open && <SecondaryButton onClick={() => setOpen(true)}>Send a message</SecondaryButton>}
      {open && <>
        {thread && <div className="pt-message-list">
          {thread.messages.map(message => (
            <div key={message.id} className="pt-stack">
              <MessageBubble body={message.body} sender={message.sender === "reporter" ? "own" : "other"}
                senderLabel={message.sender === "reporter" ? "You" : entry.label} />
              {message.sender === "owner" && <ReportAbuse target={{ kind: "message", id: message.id }} label="Report this message" />}
            </div>
          ))}
        </div>}
        {sent && <p role="status">Sent. Thank you.</p>}
        {!signedIn && thread?.balance && <p className="pt-data" style={{ margin: 0 }}>Messages left: {thread.balance.remaining}</p>}
        <TextField multiline label={`Message to ${entry.label}`} value={body} maxLength={1000} error={error || undefined}
          hint="Sent through PetTrail. No names or phone numbers." onChange={event => setBody(event.currentTarget.value)} />
        <PrimaryButton disabled={busy} onClick={() => void submit()}>{busy ? "Sending…" : "Send message"}</PrimaryButton>
      </>}
    </article>
  );
}

export function DirectoryView({ state, signedIn, onRetry }: { state: DirectoryState; signedIn: boolean; onRetry: () => void }) {
  return (
    <Screen header={<FlyerHeader title="Community" status="Volunteers, clinics, shelters · Test data only" />} action={<>
      <Link className="pt-btn pt-btn-primary" href="/community/nearby">Nearby alerts</Link>
      <Link className="pt-btn pt-btn-secondary" href="/">Back to home</Link>
    </>}>
      <p style={{ margin: 0 }}>Messages go through PetTrail. Phone numbers and addresses are not shown.</p>
      {state.status === "loading" && <p role="status">Loading…</p>}
      {state.status === "error" && <>
        <p role="alert">Could not load the directory.</p>
        <SecondaryButton onClick={onRetry}>Try again</SecondaryButton>
      </>}
      {state.status === "ready" && state.entries.length === 0 && <p>No volunteers or clinics are listed yet.</p>}
      {state.status === "ready" && state.entries.map(entry => <EntryCard key={entry.id} entry={entry} signedIn={signedIn} />)}
    </Screen>
  );
}

export function Directory() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<DirectoryState>({ status: "loading" });
  const [signedIn, setSignedIn] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    send("GET", api.directory.path, undefined, controller.signal)
      .then(value => api.directory.response.parse(value))
      .then(
        entries => { if (!controller.signal.aborted) setState({ status: "ready", entries }); },
        () => { if (!controller.signal.aborted) setState({ status: "error" }); },
      );
    send("GET", api.currentOwner.path, undefined, controller.signal).then(
      value => { if (!controller.signal.aborted) setSignedIn(!!value); },
      () => {},
    );
    return () => controller.abort();
  }, [attempt]);

  return <DirectoryView state={state} signedIn={signedIn} onRetry={() => { setState({ status: "loading" }); setAttempt(n => n + 1); }} />;
}
