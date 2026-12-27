// S1: demo data with invented names. Safe to run twice. Accounts, pets and
// photos go through the same intake handlers as the app, so passwords are hashed,
// photos are stripped of metadata and, when the embedding service at EMBED_URL is
// up, photo vectors are stored.
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { api, type ApiRequest } from "@/contracts/http";
import { createIntakeHandlers } from "@/app/api/intake/handlers";
import { seedDirectory } from "@/app/community/seed-directory";
import { mapCentre } from "@/app/_components/locationHelpers";
import { pool } from "@/lib/db/client";
import { assertLocalDatabase } from "@/lib/db/guard";

export const DEMO_PASSWORD = "demo-pass-123";

type NewPet = Omit<ApiRequest<"createPet">["body"], "lastSeen" | "lastSeenAt" | "consents">;
type DemoPet = { login: string; photos: string[]; hoursAgo: number; offset: number; pet: NewPet };

const PETS: DemoPet[] = [
  {
    login: "demo-owner", photos: ["IMG_6039.JPG", "IMG_6040.JPG", "IMG_6041.JPG"], hoursAgo: 6, offset: 0,
    pet: {
      name: "Miso", species: "cat", outdoorAccess: "indoor", generalArea: "Paper Park",
      description: "Small long-haired ginger cat with a white chest, white muzzle and white paws.",
      ownershipQuestion: "Which toy does Miso sleep with?", ownershipAnswer: "blue mouse",
    },
  },
  {
    login: "demo-neighbour", photos: ["IMG_6036.JPG"], hoursAgo: 30, offset: 0.02,
    pet: {
      name: "Domino", species: "cat", outdoorAccess: "outdoor", generalArea: "Sample Street",
      description: "Small long-haired black and white kitten with blue eyes and a black tail.",
      ownershipQuestion: "What is the name of Domino's basket?", ownershipAnswer: "the nest",
    },
  },
];

const consent = (purpose: "lost_report" | "model_processing") => ({
  purpose, noticeVersion: "1", recipients: ["PetTrail community"], countries: ["POC region"], method: "seed",
});

async function main() {
  assertLocalDatabase();
  const deferred: Array<() => Promise<void>> = [];
  const intake = createIntakeHandlers({ defer: task => { deferred.push(task); } });
  const url = (path: string) => `http://127.0.0.1${path}`;

  async function succeed(response: Response, what: string) {
    if (!response.ok) throw new Error(`${what} failed: ${response.status} ${await response.text()}`);
    return response;
  }

  async function signedIn(login: string) {
    const exists = await pool.query("SELECT 1 FROM owners WHERE login = $1", [login]);
    const route = exists.rowCount ? api.signIn : api.signUp;
    const handler = exists.rowCount ? intake.signIn : intake.signUp;
    const response = await succeed(await handler(new Request(url(route.path), {
      method: "POST", body: JSON.stringify({ login, password: DEMO_PASSWORD }),
    })), `Sign-in of ${login}`);
    const cookie = response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
    const { id } = route.response.parse(await response.json());
    return { id, cookie };
  }

  const centre = mapCentre(process.env.NEXT_PUBLIC_MAP_CENTER);
  for (const demo of PETS) {
    const owner = await signedIn(demo.login);
    const found = await pool.query("SELECT id FROM pets WHERE owner_id = $1 AND name = $2", [owner.id, demo.pet.name]);
    let petId: string | undefined = found.rows[0]?.id;
    if (!petId) {
      const response = await succeed(await intake.createPet(new Request(url(api.createPet.path), {
        method: "POST", headers: { cookie: owner.cookie },
        body: JSON.stringify({
          ...demo.pet,
          lastSeen: { lat: centre.lat + demo.offset, lon: centre.lon + demo.offset },
          lastSeenAt: new Date(Date.now() - demo.hoursAgo * 3_600_000).toISOString(),
          consents: [consent("lost_report"), consent("model_processing")],
        }),
      })), `Lost report for ${demo.pet.name}`);
      petId = api.createPet.response.parse(await response.json()).id;
    }
    const uploaded = await pool.query("SELECT count(*)::int AS count FROM photos WHERE pet_id = $1", [petId]);
    for (const file of demo.photos.slice(uploaded.rows[0].count)) {
      const form = new FormData();
      form.set("metadata", "{}");
      form.set("file", new File([new Uint8Array(await readFile(resolve("seed/photos", file)))], file, { type: "image/jpeg" }));
      const path = api.addPetPhoto.path.replace(":petId", petId);
      await succeed(await intake.addPetPhoto(
        new Request(url(path), { method: "POST", headers: { cookie: owner.cookie }, body: form }),
        { params: Promise.resolve({ petId }) },
      ), `Photo ${file}`);
    }
    // The seed's own sign-in session is not left behind.
    await intake.signOut(new Request(url(api.signOut.path), { method: "POST", headers: { cookie: owner.cookie } }));
    const vectors = await pool.query(
      "SELECT count(*)::int AS photos, count(embedding)::int AS embedded FROM photos WHERE pet_id = $1", [petId],
    );
    const { photos, embedded } = vectors.rows[0];
    console.info(`${demo.pet.name} (${demo.login}): ${photos} photo(s), ${embedded} with an embedding.`);
    if (embedded < photos) console.warn("Embedding service unavailable: start it, then run npm run db:reset for photo matching.");
  }
  for (const task of deferred) await task();
  await seedDirectory(pool);
  console.info("Demo data is ready.");
}

main()
  .catch((error: Error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
