// M1 lib/match/photo/ and M2 lib/match/text/ implement these functions.
import { z } from "zod";
import { id, PhotoCandidate, TextCandidate } from "./domain";

// Load persisted inputs by ID. Omit petId to search the eligible gallery.
// The text path handles pairs where either side lacks an embedding.
export const matchRequest = z.strictObject({ sightingId: id, petId: id.optional() });
export const photoMatches = z.array(PhotoCandidate).max(5);
export const textMatches = z.array(TextCandidate).max(5);
export type MatchPhoto = (input: z.infer<typeof matchRequest>) => Promise<z.infer<typeof photoMatches>>;
export type MatchText = (input: z.infer<typeof matchRequest>) => Promise<z.infer<typeof textMatches>>;
