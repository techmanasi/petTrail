// N1 lib/notify/ implements notify and share links.
import { z } from "zod";
import { id, nonempty } from "./domain";
export const notification = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("candidate"), candidateId: id }),
  z.strictObject({ kind: z.literal("nearby"), petId: id }),
]);
export const delivery = z.strictObject({ delivered: z.int().nonnegative(), skipped: z.int().nonnegative() });
export const subscription = z.strictObject({ endpoint: z.url(), keys: z.strictObject({ p256dh: nonempty, auth: nonempty }) });
export type Notify = (input: z.infer<typeof notification>) => Promise<z.infer<typeof delivery>>;
export type ShareLink = (petId: string) => Promise<string>;
