import { readFile, realpath, stat } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { generateText, Output } from "ai";
import { ExtractedAttributes } from "@/contracts/domain";
import { extractionRequest, extractionResult, type Extract } from "@/contracts/extract";
import { getModel } from "@/lib/llm";
import { heuristicAttributes } from "./heuristics";
import { scrubPersonalData } from "./redact";

export { extractionRequest, extractionResult } from "@/contracts/extract";
export type { Extract } from "@/contracts/extract";

export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isNotFound(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === "ENOENT";
}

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
  let realRoot: string;
  try {
    realRoot = await realpath(root);
  } catch (error) {
    if (!isNotFound(error)) {
      console.warn(`LLM extraction: cannot resolve photo storage directory: ${errorMessage(error)}`);
    }
    return null;
  }
  for (const extension of PHOTO_EXTENSIONS) {
    const path = resolve(root, `${photoId}${extension}`);
    if (path !== root && !path.startsWith(root + sep)) continue;
    let actualPath: string;
    try {
      actualPath = await realpath(path);
    } catch (error) {
      if (!isNotFound(error)) {
        console.warn(`LLM extraction: cannot resolve photo "${photoId}${extension}": ${errorMessage(error)}`);
      }
      continue;
    }
    if (actualPath !== realRoot && !actualPath.startsWith(realRoot + sep)) {
      console.warn(`LLM extraction: skipped photo "${photoId}${extension}" because its real path escapes the photo storage directory.`);
      continue;
    }
    try {
      const stats = await stat(actualPath);
      if (!stats.isFile()) continue;
      if (stats.size > MAX_PHOTO_BYTES) {
        console.warn(`LLM extraction: skipped photo "${photoId}${extension}" because it is ${stats.size} bytes (limit ${MAX_PHOTO_BYTES}).`);
        continue;
      }
      const file = await readFile(actualPath);
      if (file.length === 0) continue;
      if (file.length > MAX_PHOTO_BYTES) {
        console.warn(`LLM extraction: skipped photo "${photoId}${extension}" because it grew to ${file.length} bytes (limit ${MAX_PHOTO_BYTES}).`);
        continue;
      }
      const data = new Uint8Array(file);
      return { data, mediaType: detectImageType(path, data) };
    } catch (error) {
      console.warn(`LLM extraction: failed to read photo "${photoId}${extension}": ${errorMessage(error)}`);
    }
  }
  return null;
}

export const extract: Extract = async input => {
  const request = extractionRequest.parse(input);

  try {
    const photo = request.photoId ? await loadPhoto(request.photoId) : null;
    const fakeMode = process.env.LLM_FAKE === "1";
    if (request.photoId && !photo) {
      console.warn(`LLM extraction: photo "${request.photoId}" is unavailable; continuing without it.`);
    }
    if (request.photoId && !photo && !request.text && !fakeMode) {
      return extractionResult.parse({ attributes: heuristicAttributes(undefined), source: "fallback" });
    }

    const text = scrubPersonalData(request.text ?? "Describe the attached image.");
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
  } catch (error) {
    console.warn(`LLM extraction failed; using heuristic fallback: ${errorMessage(error)}`);
    const attributes = heuristicAttributes(request.text);
    return extractionResult.parse({ attributes, source: "fallback" });
  }
};
