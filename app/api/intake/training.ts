// Keeps a second copy of an image for training, for senders who accepted the terms.
// Nothing here ever removes a copy.
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import type { Pool } from "pg";
import { TERMS_NOTICE_VERSION } from "@/contracts/terms";
import { HttpError, type Reporter } from "./shared";

let client: S3Client | undefined;

/** S3 when TRAINING_BUCKET is set, otherwise a local folder. A failed copy fails the upload. */
export async function keepTrainingCopy(photoId: string, bytes: Uint8Array) {
  const bucket = process.env.TRAINING_BUCKET?.trim();
  try {
    if (bucket) {
      client ??= new S3Client({});
      await client.send(new PutObjectCommand({ Bucket: bucket, Key: `training/${photoId}.jpg`, Body: bytes, ContentType: "image/jpeg" }));
    } else {
      const directory = resolve(process.env.TRAINING_DIR ?? "data/training");
      await mkdir(directory, { recursive: true });
      await writeFile(resolve(directory, `${photoId}.jpg`), bytes);
    }
  } catch (error) {
    console.error("[training] could not keep a copy", error);
    throw new HttpError(503, "storage_unavailable", "Could not save the photo. Try again.");
  }
}

/** Acceptance cannot be withdrawn, so withdrawn_at is deliberately not checked. */
export async function acceptedTerms(pool: Pick<Pool, "query">, identity: Reporter) {
  const result = await pool.query(
    `SELECT 1 FROM consents c LEFT JOIN guests g ON g.id = c.guest_id
     WHERE c.purpose IN ('lost_report','sighting_report') AND c.notice_version = $2
       AND (c.owner_id = $1 OR c.guest_id = $1 OR g.owner_id = $1) LIMIT 1`, [identity.id, TERMS_NOTICE_VERSION],
  );
  return result.rows.length > 0;
}
