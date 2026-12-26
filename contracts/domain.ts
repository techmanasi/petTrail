// F3 contracts/ owns these records. B2 app/api/intake/ and B3 app/api/matches/ persist them.
import { z } from "zod";

export const id = z.uuid();
export const instant = z.iso.datetime({ offset: true });
export const nonempty = z.string().trim().min(1);
export const probability = z.number().min(0).max(1);
export const point = z.strictObject({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180) });
export const species = z.enum(["cat", "dog", "bird", "other", "unknown"]);
export const access = z.enum(["indoor", "outdoor", "unknown"]);
export const embedding = z.array(z.number()).length(768);
export const crop = z.strictObject({ x: probability, y: probability, w: probability.positive(), h: probability.positive() })
  .refine(box => box.x + box.w <= 1 && box.y + box.h <= 1, "Crop extends beyond image");
export const ExtractedAttributes = z.strictObject({
  species, colours: z.array(nonempty), markings: z.array(nonempty), size: z.enum(["small", "medium", "large", "unknown"]),
});
export type ExtractedAttributes = z.infer<typeof ExtractedAttributes>;

export const Pet = z.strictObject({
  id, ownerId: id, name: nonempty, species, outdoorAccess: access, description: nonempty,
  attributes: ExtractedAttributes.nullable(), lastSeen: point, lastSeenAt: instant, generalArea: nonempty,
  status: z.enum(["lost", "found", "reunited", "unlisted"]), falseAlertRate: probability,
  retentionUntil: instant,
});
export type Pet = z.infer<typeof Pet>;

export const Sighting = z.strictObject({
  id, reporter: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("guest"), id }), z.strictObject({ kind: z.literal("owner"), id }),
  ]), reportedPetId: id.nullable(), description: z.string(), attributes: ExtractedAttributes.nullable(),
  location: point, seenAt: instant, generalArea: nonempty,
  status: z.enum(["unlisted", "pending", "confirmed", "rejected"]), retentionUntil: instant,
});
export type Sighting = z.infer<typeof Sighting>;
export const Photo = z.strictObject({
  id, parent: z.discriminatedUnion("kind", [
    z.strictObject({ kind: z.literal("pet"), id }), z.strictObject({ kind: z.literal("sighting"), id }),
  ]), storageKey: nonempty, crop: crop.nullable(), embedding: embedding.nullable(), model: nonempty.nullable(),
  retentionUntil: instant,
});
export type Photo = z.infer<typeof Photo>;

const candidate = z.strictObject({
  id, petId: id, sightingId: id, score: probability, rank: z.int().min(1).max(5),
  decision: z.enum(["pending", "confirmed", "rejected"]), retentionUntil: instant,
});
export const PhotoCandidate = candidate.extend({ method: z.literal("photo"), action: z.enum(["push", "queue"]) });
export const TextCandidate = candidate.extend({ method: z.literal("text"), action: z.literal("queue") });
export const MatchCandidate = z.discriminatedUnion("method", [PhotoCandidate, TextCandidate]);
export type MatchCandidate = z.infer<typeof MatchCandidate>;
