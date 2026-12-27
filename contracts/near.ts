// What a volunteer may see about pets lost or sighted around them: the public
// projection plus area names and times. Never coordinates, notes or contacts.
import { z } from "zod";
import { instant, nonempty, point } from "./domain";
import { publicPet } from "./public-pet";

export const nearQuery = z.strictObject({ center: point, generalArea: z.string().max(80).optional() });
export const nearSighting = z.strictObject({ generalArea: nonempty.nullable(), seenAt: instant, confirmed: z.boolean() });
export const nearPet = z.strictObject({
  pet: publicPet, lastSeenAt: instant, lostNear: z.boolean(),
  // Only the sightings close to the point asked about.
  sightings: z.array(nearSighting),
});
