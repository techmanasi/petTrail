"use client";

import { useState } from "react";
import { api, type ApiResponse } from "@/contracts/http";
import { SecondaryButton, TextField } from "@/ui";
import { readApiError } from "./apiError";

type Place = ApiResponse<"searchPlaces">[number];

export function PlaceSearch({ disabled, onPick, near }: {
  disabled: boolean; onPick: (place: Place) => void; near: () => { lat: number; lon: number } | undefined;
}) {
  const [query, setQuery] = useState("");
  const [places, setPlaces] = useState<Place[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function search() {
    if (busy || query.trim().length < 2) return;
    setBusy(true);
    setError("");
    setPlaces(null);
    try {
      const response = await fetch(api.searchPlaces.path, {
        method: api.searchPlaces.method, headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q: query.trim(), near: near() }),
      });
      if (!response.ok) setError(await readApiError(response, "Search did not work"));
      else setPlaces(api.searchPlaces.response.parse(await response.json()));
    } catch {
      setError("Could not reach the server. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-stack" style={{ gap: "6px" }}>
      <TextField label="Search the map" name="placeSearch" value={query} maxLength={120} disabled={disabled}
        hint="A park, street or neighbourhood. Searched with OpenStreetMap."
        onChange={event => setQuery(event.currentTarget.value)}
        onKeyDown={event => {
          // Enter searches; it must not send the surrounding report.
          if (event.key === "Enter") {
            event.preventDefault();
            void search();
          }
        }} />
      <SecondaryButton disabled={disabled || busy || query.trim().length < 2} onClick={() => void search()}>
        {busy ? "Searching…" : "Search"}
      </SecondaryButton>
      {places?.length === 0 && <span className="pt-data" role="status">No place found.</span>}
      {places?.map(place => (
        <SecondaryButton key={`${place.lat},${place.lon},${place.name}`} fullWidth disabled={disabled}
          onClick={() => { setPlaces(null); onPick(place); }}>
          <span className="pt-data" style={{ color: "var(--ink)", textTransform: "none" }}>{place.name}</span>
        </SecondaryButton>
      ))}
      {error && <span role="alert" className="pt-field-error">{error}</span>}
    </div>
  );
}
