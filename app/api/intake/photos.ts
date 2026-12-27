import { mkdir, unlink } from "node:fs/promises";
import { resolve } from "node:path";
import sharp from "sharp";
import type { z } from "zod";
import type { crop } from "@/contracts/domain";
import { embedEnvironment, embedResponse } from "@/contracts/embed";
import { HttpError } from "./shared";

const MAX_PHOTO_BYTES = 10 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 24_000_000;
type Crop = z.infer<typeof crop>;
export type SanitizedPhoto = { id: string; bytes: Buffer; path: string; storageKey: string };
export type Embedding = z.infer<typeof embedResponse> | null;

export function photoPath(photoId: string) {
  return resolve(process.env.PHOTO_STORAGE_DIR ?? "data/photos", `${photoId}.jpg`);
}

export async function sanitizePhoto(file: File, photoId: string): Promise<SanitizedPhoto> {
  if (file.size === 0) throw new HttpError(400, "invalid_photo", "The photo is empty.");
  if (file.size > MAX_PHOTO_BYTES) throw new HttpError(413, "photo_too_large", "Photo exceeds the 10 MB size limit.");
  try {
    const source = Buffer.from(await file.arrayBuffer());
    const bytes = await sharp(source, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: "error" })
      .rotate()
      .jpeg({ quality: 88 })
      .toBuffer();
    const metadata = await sharp(bytes).metadata();
    const width = metadata.width ?? 0;
    const height = metadata.height ?? 0;
    if (Math.min(width, height) < 8 || Math.max(width, height) > 16 * Math.min(width, height)) {
      throw new HttpError(400, "invalid_photo", "Image is too small or too narrow.");
    }
    const path = photoPath(photoId);
    await mkdir(resolve(path, ".."), { recursive: true });
    await sharp(bytes).toFile(path);
    return { id: photoId, bytes, path, storageKey: `${photoId}.jpg` };
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, "invalid_photo", "The photo must be a valid image within the pixel limit.");
  }
}

export async function getEmbedding(photo: SanitizedPhoto, cropBox: Crop | undefined, fetchImpl: typeof fetch = fetch): Promise<Embedding> {
  try {
    const baseUrl = embedEnvironment.parse({ EMBED_URL: process.env.EMBED_URL }).EMBED_URL;
    const form = new FormData();
    form.set("file", new File([new Uint8Array(photo.bytes)], "photo.jpg", { type: "image/jpeg" }));
    if (cropBox) for (const key of ["x", "y", "w", "h"] as const) form.set(key, String(cropBox[key]));
    const response = await fetchImpl(new URL("/embed", baseUrl), {
      method: "POST", body: form, signal: AbortSignal.timeout(5_000),
    });
    if (!response.ok) return null;
    return embedResponse.parse(await response.json());
  } catch {
    return null;
  }
}

export async function removePhoto(path: string) {
  try {
    await unlink(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

export async function removePhotos(paths: string[]) {
  await Promise.all(paths.map(removePhoto));
}
