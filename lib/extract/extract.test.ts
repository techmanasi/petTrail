import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import pets from "@/fixtures/pets.json";
import sightings from "@/fixtures/sightings.json";
import { extractionResult } from "@/contracts/extract";
import { extract } from "./index";

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("extract under LLM_FAKE=1", () => {
  it("extracts the fixture pet descriptions with valid attributes", async () => {
    const pip = await extract({ text: pets[0].description });
    expect(extractionResult.parse(pip)).toEqual(pip);
    expect(pip).toEqual({ attributes: pets[0].attributes, source: "model" });

    const comet = await extract({ text: pets[1].description });
    expect(extractionResult.parse(comet)).toEqual(comet);
    expect(comet).toEqual({ attributes: pets[1].attributes, source: "model" });
  });

  it("returns valid attributes for every fixture sighting description", async () => {
    for (const sighting of sightings) {
      const result = await extract({ text: sighting.description });
      expect(extractionResult.parse(result)).toEqual(result);
      expect(result.source).toBe("model");
      expect(result.attributes.species).toBe(sighting.attributes?.species);
      expect(result.attributes.colours).toEqual(expect.arrayContaining(sighting.attributes?.colours ?? []));
    }
  });

  it("handles a pasted lost or found post without returning personal details", async () => {
    const post = "FOUND: small grey cat, white chest, wearing a red collar. Seen near Paper Park. "
      + "Contact finder@example.invalid or +1 (202) 555-0148.";
    const result = await extract({ text: post });
    expect(result).toEqual({
      attributes: { species: "cat", colours: ["grey"], markings: ["white chest"], size: "small" },
      source: "model",
    });
    expect(JSON.stringify(result)).not.toContain("example.invalid");
    expect(JSON.stringify(result)).not.toContain("555-0148");

    const lostPetPost = await extract({ text: "Lost pet: grey cat with a white tip on its tail." });
    expect(lostPetPost.attributes).toEqual({ species: "cat", colours: ["grey"], markings: ["white tail tip"], size: "small" });
  });

  it("reads a local photo fixture when PHOTO_STORAGE_DIR contains it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "pettrail-photo-"));
    try {
      const photoId = "00000000-0000-4000-8000-000000000091";
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
      await writeFile(join(directory, `${photoId}.png`), png);
      vi.stubEnv("PHOTO_STORAGE_DIR", directory);
      const result = await extract({ photoId });
      expect(extractionResult.parse(result)).toEqual(result);
      expect(result.source).toBe("model");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("still produces a valid deterministic result for a photo-only request without a stored file", async () => {
    const first = await extract({ photoId: "00000000-0000-4000-8000-000000000092" });
    const second = await extract({ photoId: "00000000-0000-4000-8000-000000000092" });
    expect(first).toEqual(second);
    expect(extractionResult.parse(first)).toEqual(first);
  });

  it("returns a usable fallback instead of throwing on model or key failure", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      vi.stubEnv("LLM_FAKE", "0");
      vi.stubEnv("GOOGLE_AI_STUDIO_KEY", "");
      vi.stubEnv("ANTHROPIC_API_KEY", "");
      vi.stubEnv("OPENAI_API_KEY", "");
      const result = await extract({ text: "Tan dog with a white chest." });
      expect(result).toEqual({
        attributes: { species: "dog", colours: ["tan"], markings: ["white chest"], size: "medium" },
        source: "fallback",
      });
      expect(extractionResult.parse(result)).toEqual(result);
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/LLM extraction failed; using heuristic fallback/));
      const photoOnly = await extract({ photoId: "00000000-0000-4000-8000-000000000093" });
      expect(photoOnly.source).toBe("fallback");
      expect(photoOnly.attributes).toEqual({ species: "unknown", colours: [], markings: [], size: "unknown" });
    } finally {
      warn.mockRestore();
    }
  });

  it("rejects a request with neither text nor photo", async () => {
    await expect(extract({} as never)).rejects.toThrow(/Supply text or a photo/);
  });
});
