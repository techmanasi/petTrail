"use client";

// The owner's side of the relay. The API returns message text only, so no finder
// contact details can reach this screen.
import { useCallback, useEffect, useState } from "react";
import { api, type ApiResponse } from "@/contracts/http";
import { formatMessageTime } from "@/app/sighting/helpers";
import { MessageBubble, SecondaryButton, TextField } from "@/ui";

type Thread = ApiResponse<"readThread">;
export type OwnerThread = { sighting: number; thread: Thread };

const threadUrl = (id: string) => api.readThread.path.replace(":threadId", encodeURIComponent(id));

// sightingIds are this pet's sightings in diary order; other pets' threads are dropped.
export async function loadOwnerThreads(sightingIds: string[], signal?: AbortSignal): Promise<OwnerThread[]> {
  const response = await fetch(api.listThreads.path, { cache: "no-store", signal });
  if (!response.ok) throw new Error(String(response.status));
  const mine = api.listThreads.response.parse(await response.json())
    .map(item => ({ threadId: item.threadId, sighting: sightingIds.indexOf(item.sightingId ?? "") + 1 }))
    .filter(item => item.sighting > 0)
    .sort((a, b) => a.sighting - b.sighting);
  return Promise.all(mine.map(async ({ threadId, sighting }) => {
    const detail = await fetch(threadUrl(threadId), { cache: "no-store", signal });
    if (!detail.ok) throw new Error(String(detail.status));
    return { sighting, thread: api.readThread.response.parse(await detail.json()) };
  }));
}

export function ThreadView({ sighting, thread: initial }: OwnerThread) {
  const [sent, setSent] = useState<Thread | null>(null);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // A refresh can be newer than our last reply, so show whichever has more messages.
  const thread = sent && sent.messages.length > initial.messages.length ? sent : initial;

  async function reply() {
    const body = draft.trim();
    if (!body) {
      setError("Write a message first.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(threadUrl(thread.id), {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ body }),
      });
      if (!response.ok) throw new Error(String(response.status));
      setSent(api.sendMessage.response.parse(await response.json()));
      setDraft("");
    } catch {
      setError("Could not send your reply. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="pt-stack" aria-label={`Messages about sighting #${sighting}`}>
      <p className="pt-data">About sighting #{sighting}</p>
      {thread.messages.length === 0 && <p>No messages yet. You can write to the finder.</p>}
      <div className="pt-message-list">
        {thread.messages.map(message => (
          <MessageBubble key={message.id} body={message.body}
            sender={message.sender === "owner" ? "own" : "other"}
            senderLabel={message.sender === "owner" ? "You" : "Finder"}
            time={formatMessageTime(message.createdAt)} />
        ))}
      </div>
      <TextField label={`Reply about sighting #${sighting}`} name="reply" multiline rows={2} value={draft}
        onChange={event => { setDraft(event.currentTarget.value); setError(""); }} error={error || undefined} />
      <SecondaryButton disabled={busy} onClick={() => void reply()}>{busy ? "Sending…" : "Send reply"}</SecondaryButton>
    </article>
  );
}

export function OwnerMessages({ sightingIds }: { sightingIds: string[] }) {
  const [attempt, setAttempt] = useState(0);
  const [threads, setThreads] = useState<OwnerThread[] | null>(null);
  const [failed, setFailed] = useState(false);
  const key = sightingIds.join(",");

  useEffect(() => {
    const controller = new AbortController();
    loadOwnerThreads(key ? key.split(",") : [], controller.signal).then(
      value => { if (!controller.signal.aborted) { setThreads(value); setFailed(false); } },
      () => { if (!controller.signal.aborted) setFailed(true); },
    );
    return () => controller.abort();
  }, [key, attempt]);

  const refresh = useCallback(() => setAttempt(n => n + 1), []);

  return (
    <section className="pt-stack" aria-labelledby="owner-messages-heading">
      <h2 id="owner-messages-heading" className="pt-heading">Messages</h2>
      {failed && <p role="alert">Could not load messages.</p>}
      {!failed && threads === null && <p role="status">Loading messages…</p>}
      {threads?.length === 0 && <p>No messages yet.</p>}
      {threads?.map(item => <ThreadView key={item.thread.id} {...item} />)}
      <SecondaryButton onClick={refresh}>Check for messages</SecondaryButton>
    </section>
  );
}
