// R1 lib/zone/ implements searchRadius. The caller supplies elapsed hours since last confirmation or loss.
import { z } from "zod";
import { access, species } from "./domain";
export const radiusRequest = z.strictObject({ species, outdoorAccess: access, elapsedHours: z.number().nonnegative() });
export const radiusMetres = z.number().nonnegative().nullable();
export type SearchRadius = (input: z.infer<typeof radiusRequest>) => z.infer<typeof radiusMetres>;
