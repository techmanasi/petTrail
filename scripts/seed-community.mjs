// Adds invented owners with lost pets, and volunteers who opt in to nearby
// alerts and report sightings, through the running app's own API.
//
//   npm run seed:community                     (app on http://127.0.0.1:3100)
//   BASE_URL=http://127.0.0.1:3000 npm run seed:community
//
// Local test data only. Safe to run twice: existing accounts are left alone.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";

const base = new URL(process.env.BASE_URL ?? "http://127.0.0.1:3100");
if (!["127.0.0.1", "localhost"].includes(base.hostname)) throw new Error("This adds test accounts, so it only runs against this machine.");

const PASSWORD = "demo-pass-123";
// The map's default centre; pets and sightings sit within a few kilometres of it.
const [lat, lon] = (process.env.NEXT_PUBLIC_MAP_CENTER ?? "25.197,55.274").split(",").map(Number);
const at = (north, east) => ({ lat: lat + north, lon: lon + east });
const ago = hours => new Date(Date.now() - hours * 3_600_000).toISOString();
const consent = (purpose, noticeVersion = "1") => ({ purpose, noticeVersion, recipients: ["PetTrail community"], countries: ["POC region"], method: "seed" });

const OWNERS = [
  { login: "test-owner-1", pets: [{ name: "Cloud", species: "cat", outdoorAccess: "indoor", generalArea: "Test Gardens", photo: "IMG_6037.JPG", hours: 20, spot: at(0.008, -0.006),
    description: "Medium long-haired cream cat with blue eyes.", question: "Where does Cloud like to sleep?", answer: "window sill" }] },
  { login: "test-owner-2", pets: [
    { name: "Biscuit", species: "cat", outdoorAccess: "indoor", generalArea: "Demo Square", photo: "IMG_6034.JPG", hours: 8, spot: at(-0.009, 0.007),
      description: "Small striped brown and white kitten with white paws.", question: "What is Biscuit's favourite toy?", answer: "feather" },
    { name: "Pearl", species: "cat", outdoorAccess: "indoor", generalArea: "Sample Street", photo: "IMG_6035.JPG", hours: 50, spot: at(0.015, 0.012),
      description: "Large long-haired white cat with a bushy tail.", question: "What sound makes Pearl come?", answer: "bell" }] },
  { login: "test-owner-3", pets: [{ name: "Rocky", species: "dog", outdoorAccess: "outdoor", generalArea: "Example Park", hours: 5, spot: at(-0.012, -0.01),
    description: "Medium brown dog with a red collar and a white chest.", question: "Which trick does Rocky know?", answer: "shake" }] },
];

const VOLUNTEERS = [
  { login: "test-volunteer-1", area: "Test Gardens", home: at(0.01, -0.005), sightings: [
    { pet: "Cloud", area: "Test Gardens gate", spot: at(0.009, -0.004), hours: 3, photo: "IMG_6038.JPG", note: "Cream fluffy cat sitting by the gate." }] },
  { login: "test-volunteer-2", area: "Example Park", home: at(-0.011, -0.012), sightings: [
    { pet: "Rocky", area: "Example Park benches", spot: at(-0.01, -0.008), hours: 2, note: "Brown dog with a red collar, friendly but would not come." }] },
  { login: "test-volunteer-3", area: "Demo Square", home: at(-0.008, 0.008), sightings: [
    { pet: "Biscuit", area: "Demo Square fountain", spot: at(-0.008, 0.009), hours: 1, note: "Small striped kitten under a bench." },
    { pet: "Miso", area: "Paper Park north side", spot: at(0.004, 0.003), hours: 4, note: "Ginger cat with white paws near the path." }] },
];

/** A signed-in session; null when the account is already there. */
async function signUp(login) {
  let cookie = "";
  const call = async (path, body, method = "POST") => {
    const json = !(body instanceof FormData);
    const response = await fetch(new URL(path, base), {
      method, body: json ? JSON.stringify(body) : body,
      headers: { ...(json ? { "Content-Type": "application/json" } : {}), ...(cookie ? { cookie } : {}) },
    });
    const set = response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
    if (set) cookie = set;
    if (!response.ok) throw Object.assign(new Error(`${login} ${path}: ${response.status} ${await response.text()}`), { status: response.status });
    return response.json();
  };
  try {
    await call("/api/intake/auth/signup", { login, password: PASSWORD });
  } catch (error) {
    if (error.status !== 409) throw error;
    console.info(`${login}: already there, left alone.`);
    return null;
  }
  return call;
}

async function upload(file) {
  return new File([await readFile(new URL(`../seed/photos/${file}`, import.meta.url))], file, { type: "image/jpeg" });
}

for (const owner of OWNERS) {
  const call = await signUp(owner.login);
  if (!call) continue;
  for (const pet of owner.pets) {
    const { id } = await call("/api/intake/pets", {
      name: pet.name, species: pet.species, outdoorAccess: pet.outdoorAccess, description: pet.description, generalArea: pet.generalArea,
      lastSeen: pet.spot, lastSeenAt: ago(pet.hours), ownershipQuestion: pet.question, ownershipAnswer: pet.answer,
      consents: [consent("lost_report"), consent("model_processing")],
    });
    if (pet.photo) {
      const form = new FormData();
      form.set("metadata", "{}");
      form.set("file", await upload(pet.photo));
      await call(`/api/intake/pets/${id}/photos`, form);
    }
    console.info(`${owner.login}: ${pet.name} reported lost.`);
  }
}

// Pet ids come from the public list, so this also finds pets seeded earlier.
const listed = await (await fetch(new URL("/api/matches/near", base), {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ center: at(0, 0) }),
})).json();
const petIds = new Map(listed.map(found => [found.pet.name, found.pet.id]));

for (const volunteer of VOLUNTEERS) {
  const call = await signUp(volunteer.login);
  if (!call) continue;
  const agreed = await call("/api/intake/consents", consent("nearby_alerts", "nearby-v1"));
  await call("/community/api/home-area", { generalArea: volunteer.area, consentId: agreed.id,
    center: { lat: Number(volunteer.home.lat.toFixed(2)), lon: Number(volunteer.home.lon.toFixed(2)) } }, "PUT");
  for (const sighting of volunteer.sightings) {
    const form = new FormData();
    form.set("metadata", JSON.stringify({ reportId: randomUUID(), reportedPetId: petIds.get(sighting.pet), seenAt: ago(sighting.hours),
      location: sighting.spot, generalArea: sighting.area, description: sighting.note,
      consents: [consent("sighting_report"), consent("model_processing")] }));
    if (sighting.photo) form.set("file", await upload(sighting.photo));
    await call("/api/intake/sightings", form);
    console.info(`${volunteer.login}: sighting of ${sighting.pet} reported.`);
  }
}
