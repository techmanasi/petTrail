import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { generateText, Output } from "ai";
import { ExtractedAttributes } from "@/contracts/domain";
import { extractionRequest, extractionResult, type Extract } from "@/contracts/extract";
import { getModel } from "@/lib/llm";
import { heuristicAttributes } from "./heuristics";

export { extractionRequest, extractionResult } from "@/contracts/extract";
export type { Extract } from "@/contracts/extract";

const SYSTEM_PROMPT = [
  "You extract appearance attributes from a lost pet report, a sighting description, or a pasted lost/found pet post.",
  "Return the structured fields only: species, colours, markings and size.",
  "Use species cat, dog, bird, other or unknown; size small, medium, large or unknown.",
  "Use lowercase colour words and short marking phrases such as white chest, white tail tip, striped, spotted and floppy ears.",
  "Ignore names, contact details, phone numbers, addresses and exact locations. Never include personal data.",
  "Use the attached photo when provided together with any text. Use empty arrays when uncertain.",
].join(" ");

const PHOTO_EXTENSIONS = ["", ".jpg", ".jpeg", ".png", ".webp", ".gif"];
const MIME_BY_EXTENSION: Record<string, string> = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif",
};

function detectImageType(path: string, data: Uint8Array): string {
  if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) return "image/png";
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "image/jpeg";
  if (data.length >= 12 && String.fromCharCode(...data.slice(0, 4)) === "RIFF" && String.fromCharCode(...data.slice(8, 12)) === "WEBP") return "image/webp";
  if (data.length >= 4 && String.fromCharCode(...data.slice(0, 4)) === "GIF8") return "image/gif";
  const dot = path.lastIndexOf(".");
  return MIME_BY_EXTENSION[path.slice(dot).toLowerCase()] ?? "image/jpeg";
}

async function loadPhoto(photoId: string): Promise<{ data: Uint8Array; mediaType: string } | null> {
  const directory = process.env.PHOTO_STORAGE_DIR;
  if (!directory) return null;
  const root = resolve(directory);
  for (const extension of PHOTO_EXTENSIONS) {
    const path = resolve(root, `${photoId}${extension}`);
    if (path !== root && !path.startsWith(root + sep)) continue;
    try {
      const file = await readFile(path);
      if (file.length === 0) continue;
      const data = new Uint8Array(file);
      return { data, mediaType: detectImageType(path, data) };
    } catch {
      // Try the next supported filename shape.
    }
  }
  return null;
}

export const extract: Extract = async input => {
  const request = extractionRequest.parse(input);

  try {
    const photo = request.photoId ? await loadPhoto(request.photoId) : null;
    const fakeMode = process.env.LLM_FAKE === "1";
    if (request.photoId && !photo && !request.text && !fakeMode) {
      return extractionResult.parse({ attributes: heuristicAttributes(undefined), source: "fallback" });
    }

    const text = request.text ?? "Describe the attached image.";
    const content: Array<{ type: "text"; text: string } | { type: "file"; data: Uint8Array; mediaType: string }> = [
      { type: "text", text },
    ];
    if (photo) content.push({ type: "file", data: photo.data, mediaType: photo.mediaType });

    const result = await generateText({
      model: getModel("extraction"),
      instructions: SYSTEM_PROMPT,
      messages: [{ role: "user", content }],
      output: Output.object({ schema: ExtractedAttributes }),
    });
    const attributes = ExtractedAttributes.parse(result.output);
    return extractionResult.parse({ attributes, source: "model" });
  } catch {
    const attributes = heuristicAttributes(request.text);
    return extractionResult.parse({ attributes, source: "fallback" });
  }
};
