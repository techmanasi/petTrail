// E1 services/embed/ implements this HTTP service.
import { z } from "zod";
import { crop, embedding, nonempty } from "./domain";

// Parse after multipart decoding. The four wire fields are decimal strings.
const cropNumber = z.string().trim().min(1).pipe(z.coerce.number());
export const embedEnvironment = z.object({ EMBED_URL: z.url().default("http://127.0.0.1:8100") });
export const embedRequest = z.union([
  z.strictObject({ file: z.file() }),
  z.strictObject({ file: z.file(), x: cropNumber, y: cropNumber, w: cropNumber, h: cropNumber })
    .superRefine(({ x, y, w, h }, ctx) => {
      if (!crop.safeParse({ x, y, w, h }).success) ctx.addIssue({ code: "custom", message: "Invalid normalized crop" });
    }),
]);
export const embedResponse = z.strictObject({ embedding, model: nonempty });
export const healthResponse = z.strictObject({ status: z.literal("ok"), model: nonempty });
export const embedApi = {
  embed: { method: "POST", path: "/embed", encoding: "multipart/form-data", request: embedRequest, response: embedResponse },
  health: { method: "GET", path: "/health", request: z.undefined(), response: healthResponse },
} as const;
export type EmbedRequest = z.output<typeof embedRequest>;
export type EmbedResponse = z.infer<typeof embedResponse>;
