import type { ApiResponse } from "@/contracts/http";

export type Diary = ApiResponse<"ownerHq">;

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function formatTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "--:--";
  return new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
    timeZone: "UTC",
  }).format(date);
}

export function sharePath(petId: string): string {
  return `/share/${encodeURIComponent(petId)}`;
}

export function flyerPath(petId: string): string {
  return `/flyer/${encodeURIComponent(petId)}`;
}

export function sightingPath(petId: string): string {
  return `/sighting?petId=${encodeURIComponent(petId)}`;
}

export function absoluteUrl(origin: string, path: string): string {
  return new URL(path, origin).toString();
}

function messageForStatus(status: number, fallback: string): string {
  if (status === 401) return "Sign in as this pet's owner to see the agent log.";
  if (status === 403) return "Only this pet's owner can see the agent log.";
  if (status === 404) return "We could not find this pet.";
  return fallback;
}

export async function fetchDiary(petId: string, signal?: AbortSignal): Promise<Diary> {
  const response = await fetch(`/api/matches/pets/${encodeURIComponent(petId)}`, {
    signal,
    cache: "no-store",
  });
  if (!response.ok) {
    let message = "";
    try {
      const body: unknown = await response.json();
      if (body && typeof body === "object" && "message" in body && typeof body.message === "string") {
        message = body.message;
      }
    } catch {
      // Ignore a non-JSON error body and use the status message.
    }
    throw new ApiError(response.status, messageForStatus(response.status, message || "Could not load the agent log. Try again."));
  }
  return (await response.json()) as Diary;
}

export function logErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Could not load the agent log. Check your connection and try again.";
}
