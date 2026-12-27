import { composeDescription, EMPTY_APPEARANCE, type Appearance } from "./appearance";
import { TERMS_NOTICE_VERSION } from "@/contracts/terms";
import { z } from "zod";
import type { ApiRequest, ApiResponse } from "@/contracts/http";
import type { Pet } from "@/contracts/domain";
import { MAX_GENERAL_AREA, MAX_PET_NAME, publicTextProblem } from "@/contracts/public-text";
import { readApiError } from "@/app/_components/apiError";
import { parseCoordinates } from "@/app/_components/locationHelpers";

export { readApiError };

export type Owner = NonNullable<ApiResponse<"currentOwner">>;
export type ConsentRecord = ApiResponse<"listConsents">[number];
export type CreatePetBody = ApiRequest<"createPet">["body"];
export type PetSpecies = Pet["species"];
export type OutdoorAccess = Pet["outdoorAccess"];

export const LOST_NOTICE_VERSION = TERMS_NOTICE_VERSION;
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
  appearance?: Appearance;
  shareLocation?: boolean;
  alertDescriptionOnly?: boolean;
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
  location?: string;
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
  const nameProblem = publicTextProblem(values.name, "Pet name", MAX_PET_NAME);
  if (!values.name.trim()) {
    errors.name = "Enter your pet's name (use a test name).";
  } else if (nameProblem) {
    errors.name = nameProblem;
  }
  if (!composeDescription(values.appearance ?? EMPTY_APPEARANCE, values.description)) {
    errors.description = "Choose a colour, size or marking, or describe your pet.";
  }
  const areaProblem = publicTextProblem(values.generalArea, "General area", MAX_GENERAL_AREA);
  if (!values.generalArea.trim()) {
    errors.generalArea = "Enter a general area or park name.";
  } else if (areaProblem) {
    errors.generalArea = areaProblem;
  }
  if (!localDateTimeToIso(values.lastSeenAtLocal)) {
    errors.lastSeenAtLocal = "Choose when your pet was last seen.";
  }

  const coords = parseCoordinates(values.latText, values.lonText);
  if (coords.missingError) {
    errors.location = coords.missingError;
  }
  if (coords.latError) {
    errors.latText = coords.latError;
  }
  if (coords.lonError) {
    errors.lonText = coords.lonError;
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

  const coords = parseCoordinates(values.latText, values.lonText);
  if (!coords.point) {
    throw new Error("Last-seen location is required.");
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
    description: composeDescription(values.appearance ?? EMPTY_APPEARANCE, values.description),
    generalArea: values.generalArea.trim(),
    lastSeen: coords.point,
    shareLocation: values.shareLocation ?? false,
    alertDescriptionOnly: values.alertDescriptionOnly ?? false,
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

export const uuidSchema = z.uuid();
