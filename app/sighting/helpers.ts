import { TERMS_NOTICE_VERSION } from "@/contracts/terms";
import { z } from "zod";
import type { ApiRequest, ApiResponse } from "@/contracts/http";
import { readApiError } from "@/app/_components/apiError";
import { parseCoordinates } from "@/app/_components/locationHelpers";

export { readApiError };

export type ReportSightingResponse = ApiResponse<"reportSighting">;
export type RelayThread = ApiResponse<"readThread">;
export type RelayMessage = RelayThread["messages"][number];
export type GuestBalance = ApiResponse<"getBalance">;
export type PublicPet = ApiResponse<"publicPet">;
export type SightingConsent = ApiRequest<"reportSighting">["body"]["metadata"]["consents"][number];

export const SIGHTING_NOTICE_VERSION = TERMS_NOTICE_VERSION;

export interface SightingFormValues {
  description: string;
  generalArea: string;
  seenAtLocal: string;
  latText: string;
  lonText: string;
  consentSightingReport: boolean;
  consentModelProcessing: boolean;
}

export interface SightingFormErrors {
  description?: string;
  generalArea?: string;
  seenAtLocal?: string;
  location?: string;
  latText?: string;
  lonText?: string;
  consentSightingReport?: string;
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

export function formatMessageTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(parsed.getHours())}:${pad(parsed.getMinutes())}`;
}

export function validateSightingForm(
  values: SightingFormValues,
  hasPhoto: boolean,
): SightingFormErrors {
  const errors: SightingFormErrors = {};

  if (!hasPhoto && !values.description.trim()) {
    errors.description = "Describe what you saw, or attach a photo above.";
  }
  if (!values.generalArea.trim()) {
    errors.generalArea = "Enter the area or landmark where you saw the animal.";
  }
  if (!localDateTimeToIso(values.seenAtLocal)) {
    errors.seenAtLocal = "Choose when you saw the animal.";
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

  if (!values.consentSightingReport) {
    errors.consentSightingReport = "Consent is required to send a sighting report.";
  }

  return errors;
}

export function buildSightingFormData(params: {
  reportId: string;
  reportedPetId: string | null;
  values: SightingFormValues;
  file: File | null;
}): FormData {
  const seenAt = localDateTimeToIso(params.values.seenAtLocal);
  if (!seenAt) {
    throw new Error("Invalid sighting date and time.");
  }

  const coords = parseCoordinates(params.values.latText, params.values.lonText);
  if (!coords.point) {
    throw new Error("Sighting location is required.");
  }

  const consents: SightingConsent[] = [
    {
      purpose: "sighting_report",
      noticeVersion: SIGHTING_NOTICE_VERSION,
      recipients: ["PetTrail community"],
      countries: ["POC region"],
      method: "checkbox",
    },
  ];

  if (params.values.consentModelProcessing) {
    consents.push({
      purpose: "model_processing",
      noticeVersion: SIGHTING_NOTICE_VERSION,
      recipients: ["Configured model provider (test data only)"],
      countries: ["POC region"],
      method: "checkbox",
    });
  }

  const metadata: ApiRequest<"reportSighting">["body"]["metadata"] = {
    reportId: params.reportId,
    ...(params.reportedPetId ? { reportedPetId: params.reportedPetId } : {}),
    seenAt,
    location: coords.point,
    generalArea: params.values.generalArea.trim(),
    description: params.values.description.trim(),
    consents,
  };

  const formData = new FormData();
  formData.set("metadata", JSON.stringify(metadata));
  if (params.file) {
    formData.set("file", params.file);
  }
  return formData;
}

export function extractRelayToken(privateLink: string): string {
  const trimmed = privateLink.trim();
  const queryIndex = trimmed.indexOf("?");
  if (queryIndex !== -1) {
    const query = new URLSearchParams(trimmed.slice(queryIndex + 1));
    const token = query.get("token");
    if (token) return token;
  }
  return trimmed;
}

export function buildPrivateLinkUrl(privateLink: string, origin: string): string {
  if (privateLink.startsWith("http://") || privateLink.startsWith("https://")) {
    return privateLink;
  }
  // The access route only accepts POST, so the link a person opens must be the sighting page.
  if (privateLink.startsWith("/api/relay/access")) {
    return `${origin}/sighting?token=${encodeURIComponent(extractRelayToken(privateLink))}`;
  }
  if (privateLink.startsWith("/")) {
    return `${origin}${privateLink}`;
  }
  return `${origin}/sighting?token=${encodeURIComponent(privateLink)}`;
}

export const uuidSchema = z.uuid();
