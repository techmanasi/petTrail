import { z } from "zod";
import type { ApiRequest, ApiResponse } from "@/contracts/http";
import { httpError } from "@/contracts/http";
import type { Pet } from "@/contracts/domain";

export type Owner = NonNullable<ApiResponse<"currentOwner">>;
export type ConsentRecord = ApiResponse<"listConsents">[number];
export type CreatePetBody = ApiRequest<"createPet">["body"];
export type PetSpecies = Pet["species"];
export type OutdoorAccess = Pet["outdoorAccess"];

export const LOST_NOTICE_VERSION = "1";
export const PHOTO_SLOTS = [
  { key: "face", label: "Face" },
  { key: "side", label: "Side" },
  { key: "mark", label: "Mark" },
] as const;

export type PhotoSlotKey = (typeof PHOTO_SLOTS)[number]["key"];

export interface LostFormValues {
  name: string;
  species: PetSpecies;
  outdoorAccess: OutdoorAccess;
  description: string;
  generalArea: string;
  lastSeenAtLocal: string;
  latText: string;
  lonText: string;
  ownershipQuestion: string;
  ownershipAnswer: string;
  consentLostReport: boolean;
  consentModelProcessing: boolean;
}

export interface LostFormErrors {
  name?: string;
  description?: string;
  generalArea?: string;
  lastSeenAtLocal?: string;
  latText?: string;
  lonText?: string;
  ownershipQuestion?: string;
  ownershipAnswer?: string;
  consentLostReport?: string;
}

export function toLocalDateTimeValue(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

let cachedClientNow: string | null = null;
export function getClientDefaultDateTime(): string {
  if (typeof window === "undefined") return "";
  if (!cachedClientNow) {
    cachedClientNow = toLocalDateTimeValue();
  }
  return cachedClientNow;
}

export function subscribeNoop(): () => void {
  return () => {};
}

export function localDateTimeToIso(localValue: string): string | null {
  if (!localValue.trim()) return null;
  const parsed = new Date(localValue);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString();
}

export function validateLostForm(values: LostFormValues): LostFormErrors {
  const errors: LostFormErrors = {};
  if (!values.name.trim()) {
    errors.name = "Enter your pet's name (use a test name).";
  }
  if (!values.description.trim()) {
    errors.description = "Describe your pet's colour, size, or markings.";
  }
  if (!values.generalArea.trim()) {
    errors.generalArea = "Enter a general area or park name.";
  }
  if (!localDateTimeToIso(values.lastSeenAtLocal)) {
    errors.lastSeenAtLocal = "Choose when your pet was last seen.";
  }
  const lat = Number(values.latText);
  if (!values.latText.trim() || Number.isNaN(lat) || lat < -90 || lat > 90) {
    errors.latText = "Enter a latitude between -90 and 90, or use current location.";
  }
  const lon = Number(values.lonText);
  if (!values.lonText.trim() || Number.isNaN(lon) || lon < -180 || lon > 180) {
    errors.lonText = "Enter a longitude between -180 and 180, or use current location.";
  }
  if (!values.ownershipQuestion.trim()) {
    errors.ownershipQuestion = "Enter a question only the owner can answer.";
  }
  if (!values.ownershipAnswer.trim()) {
    errors.ownershipAnswer = "Enter the private answer to your ownership question.";
  }
  if (!values.consentLostReport) {
    errors.consentLostReport = "Consent is required to publish a lost pet report.";
  }
  return errors;
}

export function buildCreatePetPayload(values: LostFormValues): CreatePetBody {
  const lastSeenAt = localDateTimeToIso(values.lastSeenAtLocal);
  if (!lastSeenAt) {
    throw new Error("Invalid last-seen date and time.");
  }

  const consents: CreatePetBody["consents"] = [
    {
      purpose: "lost_report",
      noticeVersion: LOST_NOTICE_VERSION,
      recipients: ["PetTrail community"],
      countries: ["POC region"],
      method: "checkbox",
    },
  ];

  if (values.consentModelProcessing) {
    consents.push({
      purpose: "model_processing",
      noticeVersion: LOST_NOTICE_VERSION,
      recipients: ["Configured model provider (test data only)"],
      countries: ["POC region"],
      method: "checkbox",
    });
  }

  return {
    name: values.name.trim(),
    species: values.species,
    outdoorAccess: values.outdoorAccess,
    description: values.description.trim(),
    generalArea: values.generalArea.trim(),
    lastSeen: {
      lat: Number(values.latText),
      lon: Number(values.lonText),
    },
    lastSeenAt,
    ownershipQuestion: values.ownershipQuestion.trim(),
    ownershipAnswer: values.ownershipAnswer.trim(),
    consents,
  };
}

export function buildPetPhotoFormData(file: File): FormData {
  const formData = new FormData();
  formData.set("metadata", JSON.stringify({}));
  formData.set("file", file);
  return formData;
}

export async function readApiError(response: Response, fallback: string): Promise<string> {
  try {
    const json: unknown = await response.json();
    const parsed = httpError.safeParse(json);
    if (parsed.success) {
      return parsed.data.message;
    }
  } catch {
    // Non-JSON error response falls back to generic message below.
  }
  return `${fallback} (HTTP ${response.status}).`;
}

export const uuidSchema = z.uuid();
