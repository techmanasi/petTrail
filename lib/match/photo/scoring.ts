import type { ExtractedAttributes } from "@/contracts/domain";

const PHOTO_WEIGHT = 0.8;
const COLOUR_WEIGHT = 0.08;
const DISTANCE_WEIGHT = 0.06;
const TIME_WEIGHT = 0.06;
const DISTANCE_SCALE_METRES = 5_000;
const TIME_SCALE_SECONDS = 30 * 24 * 60 * 60;

export interface PhotoCandidateInput {
  petId: string;
  cosine: number;
  falseAlertRate: number;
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

export interface RankedPhotoCandidate {
  petId: string;
  score: number;
  rank: number;
  action: "push" | "queue";
  retentionUntil: string;
}

function clamp01(value: number) {
  return Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
}

function normaliseTerms(terms: readonly string[] | undefined) {
  return new Set((terms ?? []).map(term => term.trim().toLowerCase()).filter(Boolean));
}

/** Missing colours are neutral; contradictory colours only lower the score. */
export function colourSimilarity(
  petAttributes: ExtractedAttributes | null,
  sightingAttributes: ExtractedAttributes | null,
) {
  const petColours = normaliseTerms(petAttributes?.colours);
  const sightingColours = normaliseTerms(sightingAttributes?.colours);
  if (!petColours.size || !sightingColours.size) return 0.5;
  let intersection = 0;
  for (const colour of petColours) if (sightingColours.has(colour)) intersection += 1;
  return intersection / (petColours.size + sightingColours.size - intersection);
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

export function scorePhoto(input: {
  cosine: number;
  colour: number;
  distance: number;
  time: number;
}) {
  return clamp01(
    PHOTO_WEIGHT * clamp01(input.cosine)
    + COLOUR_WEIGHT * clamp01(input.colour)
    + DISTANCE_WEIGHT * clamp01(input.distance)
    + TIME_WEIGHT * clamp01(input.time),
  );
}

/**
 * M3 owns calibrated thresholds. Until then, the owner's false-alert rate is
 * mapped to the simplest provisional cut-off: 1 - falseAlertRate.
 */
export function photoAction(score: number, falseAlertRate: number): "push" | "queue" {
  return clamp01(score) > 1 - clamp01(falseAlertRate) ? "push" : "queue";
}

export function rankPhotoCandidates(rows: readonly PhotoCandidateInput[]): RankedPhotoCandidate[] {
  return rows.map(row => {
    const metres = distanceMetres(
      row.petLatitude,
      row.petLongitude,
      row.sightingLatitude,
      row.sightingLongitude,
    );
    const secondsSinceLost = (row.seenAt.getTime() - row.lastSeenAt.getTime()) / 1_000;
    const score = scorePhoto({
      cosine: row.cosine,
      colour: colourSimilarity(row.petAttributes, row.sightingAttributes),
      distance: distanceSimilarity(metres),
      time: timeSimilarity(secondsSinceLost),
    });
    return {
      petId: row.petId,
      score,
      action: photoAction(score, row.falseAlertRate),
      retentionUntil: new Date(Math.min(
        row.petRetentionUntil.getTime(),
        row.sightingRetentionUntil.getTime(),
      )).toISOString(),
    };
  }).sort((left, right) => right.score - left.score || (left.petId < right.petId ? -1 : left.petId > right.petId ? 1 : 0))
    .slice(0, 5)
    .map((candidate, index) => ({ ...candidate, rank: index + 1 }));
}
