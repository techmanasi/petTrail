import type { ApiResponse } from "@/contracts/http";

export type PublicPetView = ApiResponse<"publicPet">;

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function speciesWord(species: PublicPetView["species"]): string {
  return species === "cat" || species === "dog" || species === "bird" ? species : "pet";
}

export function sightingPath(petId: string): string {
  return `/sighting?petId=${encodeURIComponent(petId)}`;
}

export function sightingUrl(origin: string, petId: string): string {
  return new URL(sightingPath(petId), origin).toString();
}

function messageForStatus(status: number, fallback: string): string {
  if (status === 400) return "This flyer link is not valid.";
  if (status === 404) return "This flyer is not available.";
  return fallback;
}

export async function fetchPublicPet(petId: string, signal?: AbortSignal): Promise<PublicPetView> {
  const response = await fetch(`/api/matches/share/${encodeURIComponent(petId)}`, {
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
    throw new ApiError(response.status, messageForStatus(response.status, message || "Could not load this flyer. Try again."));
  }
  return (await response.json()) as PublicPetView;
}

export function flyerErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return "Could not load this flyer. Check your connection and try again.";
}
