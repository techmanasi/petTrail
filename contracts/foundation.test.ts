// F3 contracts/ tests shared boundaries before downstream implementations exist.
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { z } from "zod";
import pets from "../fixtures/pets.json";
import sightings from "../fixtures/sightings.json";
import config from "../config/models.json";
import { Pet, Sighting, TextCandidate } from "./domain";
import { embedRequest, embedResponse } from "./embed";
import { api } from "./http";
import { modelConfig, registryEnvironment } from "./llm";

it("parses fictional pets, text-only sightings and the ordered model config", () => {
  expect(z.array(Pet).min(1).parse(pets)).toEqual(pets);
  expect(z.array(Sighting).min(1).parse(sightings)).toEqual(sightings);
  expect(modelConfig.parse(config)).toEqual(config);
  expect(registryEnvironment.parse({ LLM_FAKE: "1" }).LLM_FAKE).toBe("1");
});

it("validates binary uploads, complete normalized crops and 768-component vectors", () => {
  const file = new File(["synthetic"], "test.png", { type: "image/png" });
  expect(embedRequest.parse({ file })).toEqual({ file });
  expect(embedRequest.parse({ file, x: "0", y: ".5", w: "1", h: ".5" })).toMatchObject({ w: 1 });
  for (const invalid of [{ x: "0" }, { x: ".6", y: "0", w: ".5", h: "1" }]) {
    expect(embedRequest.safeParse({ file, ...invalid }).success).toBe(false);
  }
  expect(embedResponse.safeParse({ embedding: Array(768).fill(0), model: "fixture" }).success).toBe(true);
  expect(embedResponse.safeParse({ embedding: [1], model: "fixture" }).success).toBe(false);
});

it("only allows queuing for text matches", () => {
  const candidate = { id: pets[0].id, petId: pets[0].id, sightingId: sightings[0].id, method: "text",
    score: 0.8, rank: 1, decision: "pending", retentionUntil: pets[0].retentionUntil };
  expect(TextCandidate.safeParse({ ...candidate, action: "queue" }).success).toBe(true);
  expect(TextCandidate.safeParse({ ...candidate, action: "push" }).success).toBe(false);
});

it("requires evidence at intake and excludes exact locations from public share data", () => {
  const metadata = { reportId: sightings[0].id, seenAt: sightings[0].seenAt, location: sightings[0].location,
    generalArea: "Paper Park", description: "Grey cat", consents: [{ purpose: "sighting_report", noticeVersion: "1",
      recipients: [], countries: [], method: "checkbox" }] };
  const request = { params: {}, query: {}, body: { metadata } };
  expect(api.reportSighting.request.safeParse(request).success).toBe(true);
  expect(api.reportSighting.request.safeParse({ ...request, body: { metadata: { ...metadata, description: "  " } } }).success).toBe(false);
  const { id, name, species, description, generalArea } = pets[0];
  const share = { id, name, species, description, generalArea, photoIds: [] };
  expect(api.publicPet.response.safeParse(share).success).toBe(true);
  expect(api.publicPet.response.safeParse({ ...share, lastSeen: pets[0].lastSeen }).success).toBe(false);
});

it("mounts every documented app method and path", async () => {
  for (const { path, method } of Object.values(api)) {
    const file = `app${path.replace(/:(\w+)/g, "[$1]")}/route.ts`;
    const handler = await import(resolve(file));
    expect(typeof handler[method], file).toBe("function");
  }
});
