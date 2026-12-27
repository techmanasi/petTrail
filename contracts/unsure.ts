import { z } from "zod";

export const UNSURE_REASONS = { image: "Image not clear", description: "Vague description", other: "Other" } as const;
export const unsureBody = z.strictObject({
  reason: z.enum(["image", "description", "other"]), note: z.string().trim().max(200).optional(),
}).refine(body => body.reason !== "other" || !!body.note, "Write your reason.");
export type UnsureBody = z.infer<typeof unsureBody>;
