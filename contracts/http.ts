// B2 app/api/intake/, B3 app/api/matches/, B4 app/api/relay/ and N2 app/community/
// own the HTTP adapters below. B1 lib/auth/, G2 lib/pipeline/ and N1 lib/notify/ supply domain operations.
import { z } from "zod";
import { crop, id, instant, nonempty, Pet, point, probability } from "./domain";
import { credentials, owner } from "./auth";
import { balance } from "./balance";
import { extractionRequest, extractionResult } from "./extract";
import { subscription } from "./notify";
import { publicPet } from "./public-pet";
import { publicGeneralArea, publicPetName } from "./public-text";
import { nearPet, nearQuery } from "./near";
import { agentResult, agentStep } from "./agent";
import { alertSettings, setPause } from "./alerts";
import { unsureBody } from "./unsure";

const none = z.undefined();
const empty = z.strictObject({});
const ok = z.strictObject({ ok: z.literal(true) });
const identifier = z.strictObject({ id });
const consent = z.strictObject({
  purpose: z.enum(["lost_report", "sighting_report", "model_processing", "relay", "nearby_alerts"]),
  noticeVersion: nonempty, recipients: z.array(nonempty), countries: z.array(nonempty), method: nonempty,
});
function intakeConsents(required: "lost_report" | "sighting_report") {
  return z.array(consent).refine(grants => grants.some(grant => grant.purpose === required),
    `Consent for ${required} is required`);
}
const newPet = Pet.pick({ description: true, species: true, outdoorAccess: true, lastSeen: true, lastSeenAt: true })
  .extend({ name: publicPetName, generalArea: publicGeneralArea, ownershipQuestion: nonempty, ownershipAnswer: nonempty, shareLocation: z.boolean().optional(), alertDescriptionOnly: z.boolean().optional(), consents: intakeConsents("lost_report") });
// Multipart fields: metadata is JSON text, file is a single binary part.
// Validate decoded metadata and the File together before performing any writes.
const sightingUpload = z.strictObject({
  metadata: z.strictObject({ reportId: id, reportedPetId: id.optional(), seenAt: instant, location: point,
    generalArea: nonempty, description: z.string(), crop: crop.optional(), consents: intakeConsents("sighting_report") }),
  file: z.file().optional(),
}).refine(({ metadata, file }) => (!!file || !!metadata.description.trim()) && (!metadata.crop || !!file),
  "Supply a description or photo. A crop requires a photo.");
const photoUpload = z.strictObject({ file: z.file(), metadata: z.strictObject({ crop: crop.optional() }) });
const coarsePoint = point.refine(p => [p.lat, p.lon].every(n => Number(n.toFixed(2)) === n), "Round coordinates to two decimals");
const evidence = z.strictObject({ id, description: z.string(), generalArea: nonempty, seenAt: instant, photoIds: z.array(id) });
const sightingView = z.discriminatedUnion("decision", [
  evidence.extend({ decision: z.enum(["pending", "rejected"]), location: coarsePoint }),
  evidence.extend({ decision: z.literal("confirmed"), location: point }),
]);
const review = z.strictObject({ id, petId: id, sighting: sightingView, score: probability, method: z.enum(["text", "photo"]), rank: z.int().min(1).max(5),
  // Set when the owner answered "Not sure"; the decision stays pending.
  unsureReason: z.string().optional() });
const reviewPet = Pet.pick({ id: true, name: true, species: true, description: true, generalArea: true })
  .extend({ photoIds: z.array(id) });
const diary = z.strictObject({ pet: Pet, candidates: z.array(review), radiusMetres: z.number().nonnegative().nullable(),
  center: point, confirmedTrail: z.array(point), steps: z.array(agentStep), latestDrafts: agentResult.shape.drafts, shareLocation: z.boolean().optional(), alertDescriptionOnly: z.boolean().optional() });
const message = z.strictObject({ id, sender: z.enum(["owner", "reporter"]), body: nonempty, createdAt: instant });
const thread = z.strictObject({ id, messages: z.array(message), balance: balance.nullable() });
const directoryEntry = z.strictObject({ id, label: nonempty, kind: z.enum(["clinic", "volunteer", "shelter"]), generalArea: nonempty });
const abuseTarget = z.strictObject({ kind: z.enum(["pet", "sighting", "message"]), id });
export const httpError = z.strictObject({ code: nonempty, message: nonempty });
type Access = "public" | "reporter" | "owner" | "petOwner" | "threadMember" | "photoViewer";
function route<const M extends string, const P extends string, B extends z.ZodType, R extends z.ZodType, A extends z.ZodType>(
  method: M, path: P, access: Access, params: A, body: B, response: R, encoding: "json" | "multipart/form-data" | "none" = "json",
) {
  return { method, path, access, encoding, request: z.strictObject({ params, query: empty, body }), response };
}
const petParams = z.strictObject({ petId: id });
const sightingParams = z.strictObject({ sightingId: id });
const candidateParams = z.strictObject({ candidateId: id });
const photoParams = z.strictObject({ photoId: id });
const threadParams = z.strictObject({ threadId: id });
export const api = {
  // B2 intake adapters. Account and session operations delegate to B1.
  signUp: route("POST", "/api/intake/auth/signup", "public", empty, credentials, owner),
  signIn: route("POST", "/api/intake/auth/login", "public", empty, credentials, owner),
  signOut: route("POST", "/api/intake/auth/logout", "owner", empty, none, ok, "none"),
  currentOwner: route("GET", "/api/intake/auth/me", "public", empty, none, owner.nullable(), "none"),
  deleteAccount: route("DELETE", "/api/intake/auth/me", "owner", empty, none, ok, "none"),
  createPet: route("POST", "/api/intake/pets", "owner", empty, newPet, Pet),
  deletePet: route("DELETE", "/api/intake/pets/:petId", "petOwner", petParams, none, ok, "none"),
  addPetPhoto: route("POST", "/api/intake/pets/:petId/photos", "petOwner", petParams, photoUpload, identifier, "multipart/form-data"),
  reportSighting: route("POST", "/api/intake/sightings", "public", empty, sightingUpload,
    z.strictObject({ sightingId: id, threadId: id.nullable(), privateLink: nonempty.nullable(), balance: balance.nullable() }), "multipart/form-data"),
  deleteSighting: route("DELETE", "/api/intake/sightings/:sightingId", "reporter", sightingParams, none, ok, "none"),
  deletePhoto: route("DELETE", "/api/intake/photos/:photoId", "reporter", photoParams, none, ok, "none"),
  getAlertSettings: route("GET", "/api/intake/alerts", "owner", empty, none, alertSettings, "none"),
  setAlertPause: route("PUT", "/api/intake/alerts", "owner", empty, setPause, alertSettings),
  // Place names from a public geocoder, for moving the map. Sent only when the user presses Search.
  searchPlaces: route("POST", "/api/intake/places", "public", empty, z.strictObject({ q: z.string().trim().min(2).max(120), near: point.optional() }),
    z.array(z.strictObject({ name: nonempty, lat: z.number(), lon: z.number() }))),
  // Successful response is sanitized image bytes, with the corresponding image Content-Type.
  readPhoto: route("GET", "/api/intake/photos/:photoId", "photoViewer", photoParams, none, z.instanceof(Blob), "none"),
  extract: route("POST", "/api/intake/extract", "reporter", empty, extractionRequest, extractionResult),
  listConsents: route("GET", "/api/intake/consents", "reporter", empty, none,
    z.array(z.strictObject({ id, purpose: consent.shape.purpose, withdrawnAt: instant.nullable() })), "none"),
  giveConsent: route("POST", "/api/intake/consents", "reporter", empty, consent, identifier),
  withdrawConsent: route("DELETE", "/api/intake/consents/:id", "reporter", identifier, none, ok, "none"),
  // B3 owner and public projections. Only the linked pet owner receives review records.
  ownerHq: route("GET", "/api/matches/pets/:petId", "petOwner", petParams, none, diary, "none"),
  listPets: route("GET", "/api/matches/pets", "owner", empty, none, z.array(Pet), "none"),
  publicPet: route("GET", "/api/matches/share/:petId", "public", petParams, none, publicPet, "none"),
  editThreshold: route("PATCH", "/api/matches/pets/:petId", "petOwner", petParams, z.strictObject({ falseAlertRate: probability }), ok),
  setDescriptionAlerts: route("PUT", "/api/matches/pets/:petId/description-alerts", "petOwner", petParams, z.strictObject({ alertDescriptionOnly: z.boolean() }), ok),
  // A POST so the point asked about never appears in a URL or a server log.
  nearMe: route("POST", "/api/matches/near", "public", empty, nearQuery, z.array(nearPet)),
  setShareLocation: route("PUT", "/api/matches/pets/:petId/location", "petOwner", petParams, z.strictObject({ shareLocation: z.boolean() }), ok),
  markFound: route("POST", "/api/matches/pets/:petId/found", "petOwner", petParams, none, ok, "none"),
  review: route("GET", "/api/matches/:candidateId", "petOwner", candidateParams, none,
    review.extend({ pet: reviewPet, ownershipQuestion: nonempty }), "none"),
  confirm: route("POST", "/api/matches/:candidateId/confirm", "petOwner", candidateParams, z.strictObject({ answer: nonempty }), review),
  unsure: route("POST", "/api/matches/:candidateId/unsure", "petOwner", candidateParams, unsureBody, ok),
  reject: route("POST", "/api/matches/:candidateId/reject", "petOwner", candidateParams, none, ok, "none"),
  // B4 relay. Private-link exchange sets an HttpOnly thread-scoped cookie.
  openThread: route("POST", "/api/relay/access", "public", empty, z.strictObject({ token: nonempty }), z.strictObject({ threadId: id })),
  listThreads: route("GET", "/api/relay/threads", "reporter", empty, none, z.array(z.strictObject({ threadId: id, sightingId: id.nullable() })), "none"),
  readThread: route("GET", "/api/relay/threads/:threadId", "threadMember", threadParams, none, thread, "none"),
  sendMessage: route("POST", "/api/relay/threads/:threadId", "threadMember", threadParams, z.strictObject({ body: nonempty }), thread),
  getBalance: route("GET", "/api/relay/balance", "reporter", empty, none, balance.nullable(), "none"),
  // N2 community adapters use N1 for push subscriptions.
  pushKey: route("GET", "/community/api/push-key", "public", empty, none, z.strictObject({ publicKey: z.string().nullable() }), "none"),
  subscribe: route("POST", "/community/api/subscriptions", "owner", empty, subscription, identifier),
  unsubscribe: route("DELETE", "/community/api/subscriptions/:id", "owner", identifier, none, ok, "none"),
  optInNearby: route("PUT", "/community/api/home-area", "owner", empty, z.strictObject({ generalArea: nonempty, center: coarsePoint, consentId: id }), ok),
  optOutNearby: route("DELETE", "/community/api/home-area", "owner", empty, none, ok, "none"),
  directory: route("GET", "/community/api/directory", "public", empty, none, z.array(directoryEntry), "none"),
  contactDirectory: route("POST", "/community/api/directory/:id/contact", "reporter", identifier, z.strictObject({ body: nonempty }), z.strictObject({ threadId: id })),
  reportAbuse: route("POST", "/community/api/reports", "reporter", empty, z.strictObject({ target: abuseTarget, reason: nonempty }), identifier),
} as const;

export type ApiRequest<K extends keyof typeof api> = z.infer<(typeof api)[K]["request"]>;
export type ApiResponse<K extends keyof typeof api> = z.infer<(typeof api)[K]["response"]>;
