"use client";

// U3: add a photo to a pet after the lost report. Calls the real addPetPhoto
// route from contracts/http.ts with a multipart body (metadata JSON part plus
// the file part). No mocks in the app: failures are shown, never faked.
import Link from "next/link";
import { useState, type FormEvent } from "react";
import { TermsNote } from "@/app/_components/TermsNote";
import { api } from "@/contracts/http";
import { FlyerHeader, PhotoSlot, PrimaryButton, Screen, TextField } from "@/ui";
import { requestOwner } from "../../owner-resource";

export function AddPhoto({ petId }: { petId: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !file) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      // Multipart fields: metadata is JSON text, file is a single binary part.
      const body = new FormData();
      body.append("metadata", JSON.stringify({}));
      body.append("file", file);
      await requestOwner(api.addPetPhoto, petId, { body });
      setMessage("Photo added. It will be used for the next match check.");
      setFile(null);
      setFileName("");
    } catch {
      setError("Could not upload the photo. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen
      header={<FlyerHeader title="Add a photo" status="Owner HQ · photos can be added later" />}
      action={
        <>
          <PrimaryButton type="submit" disabled={busy || !file}>
            {busy ? "Adding…" : "Add photo"}
          </PrimaryButton>
          <Link className="pt-btn pt-btn-secondary" href={`/pet/${petId}`}>Back to Owner HQ</Link>
        </>
      }
      onSubmit={submit}
    >
      <p>Adding a photo helps check possible sightings. Descriptions still work on their own.</p>
      <TermsNote />
      <PhotoSlot
        label="New photo"
        caption={fileName ? fileName : "Choose a file"}
        upload
        disabled={busy}
        onFileSelect={selected => {
          setFile(selected);
          setFileName(selected ? selected.name : "");
        }}
      />
      <TextField
        label="Photo file name"
        name="photoName"
        value={fileName}
        onChange={event => setFileName(event.currentTarget.value)}
        hint="Optional. Shown so you can see which file you picked."
      />
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </Screen>
  );
}
