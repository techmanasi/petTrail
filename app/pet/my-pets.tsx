"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { readApiError } from "@/app/_components/apiError";
import { api, type ApiResponse } from "@/contracts/http";
import { ChoiceChip, FlyerHeader, PrimaryButton, Screen, SecondaryButton, TextField } from "@/ui";

type Pet = ApiResponse<"listPets">[number];
export type MyPetsState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "signedOut" }
  | { status: "ready"; pets: Pet[] };

export async function loadMyPets(signal?: AbortSignal): Promise<MyPetsState> {
  const session = await fetch(api.currentOwner.path, { cache: "no-store", signal });
  if (session.status === 401) return { status: "signedOut" };
  if (!session.ok) throw new Error(String(session.status));
  if (!api.currentOwner.response.parse(await session.json())) return { status: "signedOut" };
  const response = await fetch(api.listPets.path, { cache: "no-store", signal });
  if (!response.ok) throw new Error(String(response.status));
  return { status: "ready", pets: api.listPets.response.parse(await response.json()) };
}

export function MyPetsView({ state, onChanged }: { state: MyPetsState; onChanged: () => void }) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function post(path: string, body?: object) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(path, {
        method: "POST",
        ...(body ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      if (!response.ok) {
        setError(await readApiError(response, "That did not work"));
        return;
      }
      setPassword("");
      onChanged();
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!login.trim() || !password) {
      setError("Enter a test username and password.");
      return;
    }
    void post(mode === "signup" ? api.signUp.path : api.signIn.path, { login: login.trim(), password });
  }

  const header = <FlyerHeader title="My pets" status="Owner HQ · Test data only" />;
  const home = <Link className="pt-btn pt-btn-secondary" href="/">Back to home</Link>;

  if (state.status === "signedOut") {
    return (
      <Screen header={header} onSubmit={submit} action={
        <>
          <PrimaryButton type="submit" disabled={busy}>{mode === "signup" ? "Create account" : "Log in"}</PrimaryButton>
          {home}
        </>
      }>
        <p>Log in to see your lost pets, sightings and messages.</p>
        <div className="pt-row" role="group" aria-label="Account action">
          <ChoiceChip label="Log in" selected={mode === "login"} onClick={() => { setMode("login"); setError(""); }} />
          <ChoiceChip label="Sign up" selected={mode === "signup"} onClick={() => { setMode("signup"); setError(""); }} />
        </div>
        <TextField label="Username" name="ownerLogin" autoComplete="username" value={login}
          onChange={event => setLogin(event.currentTarget.value)} hint="Test username only, no real email or phone." />
        <TextField label="Password" name="ownerPassword" type="password" value={password}
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          onChange={event => setPassword(event.currentTarget.value)} />
        {error && <p role="alert" className="pt-field-error">{error}</p>}
      </Screen>
    );
  }

  return (
    <Screen header={header} action={
      <>
        <Link className="pt-btn pt-btn-primary" href="/lost">Report a lost pet</Link>
        {home}
      </>
    }>
      {state.status === "loading" && <p role="status">Loading…</p>}
      {state.status === "error" && <>
        <p role="alert">Could not load your pets.</p>
        <SecondaryButton onClick={onChanged}>Try again</SecondaryButton>
      </>}
      {state.status === "ready" && <>
        {state.pets.length === 0 && <p>No pets yet.</p>}
        {state.pets.map(pet => (
          <Link key={pet.id} className="pt-btn pt-btn-secondary" href={`/pet/${pet.id}`}>
            {pet.name} · {pet.status}
          </Link>
        ))}
        <Link className="pt-btn pt-btn-secondary" href="/settings">Alert settings</Link>
        <SecondaryButton disabled={busy} onClick={() => void post(api.signOut.path)}>Log out</SecondaryButton>
        {error && <p role="alert" className="pt-field-error">{error}</p>}
      </>}
    </Screen>
  );
}

export function MyPets() {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<MyPetsState>({ status: "loading" });

  useEffect(() => {
    const controller = new AbortController();
    loadMyPets(controller.signal).then(
      value => { if (!controller.signal.aborted) setState(value); },
      () => { if (!controller.signal.aborted) setState({ status: "error" }); },
    );
    return () => controller.abort();
  }, [attempt]);

  return <MyPetsView state={state} onChanged={() => setAttempt(n => n + 1)} />;
}
