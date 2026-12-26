import type { ExtractedAttributes } from "@/contracts/domain";

const DESCRIPTION_WEIGHT = 0.3;
const COLOUR_WEIGHT = 0.2;
const MARKINGS_WEIGHT = 0.15;
const SIZE_WEIGHT = 0.05;
const AREA_WEIGHT = 0.05;
const DISTANCE_WEIGHT = 0.1;
const TIME_WEIGHT = 0.15;
const DISTANCE_SCALE_METRES = 5_000;
const TIME_SCALE_SECONDS = 30 * 24 * 60 * 60;
const STOP_WORDS = new Set([
  "a", "an", "and", "animal", "are", "at", "cat", "dog", "for", "found", "in", "is",
  "it", "near", "of", "on", "pet", "saw", "seen", "the", "this", "to", "was", "with",
]);

export interface TextCandidateInput {
  petId: string;
  petDescription: string;
  sightingDescription: string;
  petGeneralArea: string;
  sightingGeneralArea: string;
  petAttributes: ExtractedAttributes | null;
  sightingAttributes: ExtractedAttributes | null;
  petLatitude: number;
  petLongitude: number;
  sightingLatitude: number;
  sightingLongitude: number;
  lastSeenAt: Date;
  seenAt: Date;
  petRetentionUntil: Date;
  sightingRetentionUntil: Date;
}

export interface RankedTextCandidate {
  petId: string;
  score: number;
  rank: number;
  action: "queue";
  retentionUntil: string;
}

function clamp01(value: number) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function normaliseTerms(terms: readonly string[] | undefined) {
  return new Set((terms ?? []).map(term => term.trim().toLowerCase()).filter(Boolean));
}

function setSimilarity(left: ReadonlySet<string>, right: ReadonlySet<string>) {
  if (!left.size || !right.size) return 0.5;
  let intersection = 0;
  for (const value of left) if (right.has(value)) intersection += 1;
  return intersection / (left.size + right.size - intersection);
}

function words(value: string) {
  return new Set((value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(word => !STOP_WORDS.has(word)));
}

export function descriptionSimilarity(petDescription: string, sightingDescription: string) {
  return setSimilarity(words(petDescription), words(sightingDescription));
}

export function colourSimilarity(
  petAttributes: ExtractedAttributes | null,
  sightingAttributes: ExtractedAttributes | null,
) {
  return setSimilarity(normaliseTerms(petAttributes?.colours), normaliseTerms(sightingAttributes?.colours));
}

export function markingsSimilarity(
  petAttributes: ExtractedAttributes | null,
  sightingAttributes: ExtractedAttributes | null,
) {
  return setSimilarity(
    words((petAttributes?.markings ?? []).join(" ")),
    words((sightingAttributes?.markings ?? []).join(" ")),
  );
}

export function sizeSimilarity(
  petAttributes: ExtractedAttributes | null,
  sightingAttributes: ExtractedAttributes | null,
) {
  const petSize = petAttributes?.size;
  const sightingSize = sightingAttributes?.size;
  if (!petSize || !sightingSize || petSize === "unknown" || sightingSize === "unknown") return 0.5;
  return petSize === sightingSize ? 1 : 0;
}

export function distanceMetres(
  petLatitude: number,
  petLongitude: number,
  sightingLatitude: number,
  sightingLongitude: number,
) {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(sightingLatitude - petLatitude);
  const longitudeDelta = radians(sightingLongitude - petLongitude);
  const petLatitudeRadians = radians(petLatitude);
  const sightingLatitudeRadians = radians(sightingLatitude);
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(petLatitudeRadians) * Math.cos(sightingLatitudeRadians) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(haversine)));
}

export function distanceSimilarity(metres: number) {
  return Math.exp(-Math.max(0, metres) / DISTANCE_SCALE_METRES);
}

export function timeSimilarity(secondsSinceLost: number) {
  return Math.exp(-Math.max(0, secondsSinceLost) / TIME_SCALE_SECONDS);
}

export function scoreText(input: {
  description: number;
  colour: number;
  markings: number;
  size: number;
  area: number;
  distance: number;
  time: number;
}) {
  return clamp01(
    DESCRIPTION_WEIGHT * clamp01(input.description)
    + COLOUR_WEIGHT * clamp01(input.colour)
    + MARKINGS_WEIGHT * clamp01(input.markings)
    + SIZE_WEIGHT * clamp01(input.size)
    + AREA_WEIGHT * clamp01(input.area)
    + DISTANCE_WEIGHT * clamp01(input.distance)
    + TIME_WEIGHT * clamp01(input.time),
  );
}

export function rankTextCandidates(rows: readonly TextCandidateInput[]): RankedTextCandidate[] {
  return rows.map(row => {
    const metres = distanceMetres(
      row.petLatitude,
      row.petLongitude,
      row.sightingLatitude,
      row.sightingLongitude,
    );
    const secondsSinceLost = (row.seenAt.getTime() - row.lastSeenAt.getTime()) / 1_000;
    return {
      petId: row.petId,
      score: scoreText({
        description: descriptionSimilarity(row.petDescription, row.sightingDescription),
        colour: colourSimilarity(row.petAttributes, row.sightingAttributes),
        markings: markingsSimilarity(row.petAttributes, row.sightingAttributes),
        size: sizeSimilarity(row.petAttributes, row.sightingAttributes),
        area: descriptionSimilarity(row.petGeneralArea, row.sightingGeneralArea),
        distance: distanceSimilarity(metres),
        time: timeSimilarity(secondsSinceLost),
      }),
      action: "queue" as const,
      retentionUntil: new Date(Math.min(
        row.petRetentionUntil.getTime(),
        row.sightingRetentionUntil.getTime(),
      )).toISOString(),
    };
  }).sort((left, right) => right.score - left.score || (left.petId < right.petId ? -1 : left.petId > right.petId ? 1 : 0))
    .slice(0, 5)
    .map((candidate, index) => ({ ...candidate, rank: index + 1 }));
}
