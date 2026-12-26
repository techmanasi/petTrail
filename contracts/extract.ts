// L2 lib/extract/ implements extract for intake and pasted posts.
import { z } from "zod";
import { id, nonempty, ExtractedAttributes } from "./domain";
export const extractionRequest = z.strictObject({ text: nonempty.optional(), photoId: id.optional() })
  .refine(value => !!(value.text || value.photoId), "Supply text or a photo");
export const extractionResult = z.strictObject({ attributes: ExtractedAttributes, source: z.enum(["model", "fallback"]) });
export type Extract = (input: z.infer<typeof extractionRequest>) => Promise<z.infer<typeof extractionResult>>;
