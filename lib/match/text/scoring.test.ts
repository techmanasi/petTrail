import { describe, expect, it } from "vitest";
import type { ExtractedAttributes } from "@/contracts/domain";
import {
  colourSimilarity,
  descriptionSimilarity,
  markingsSimilarity,
  rankTextCandidates,
  scoreText,
  sizeSimilarity,
} from "./scoring";
import type { TextCandidateInput } from "./scoring";

const attributes = (overrides: Partial<ExtractedAttributes> = {}): ExtractedAttributes => ({
  species: "cat",
  colours: ["black", "white"],
  markings: ["white chest"],
  size: "small",
  ...overrides,
});

const baseRow: TextCandidateInput = {
  petId: "00000000-0000-4000-8000-000000000001",
  petDescription: "Small black cat with a white chest and a short tail",
  sightingDescription: "Black cat, white chest, short tail",
  petGeneralArea: "Test Park",
  sightingGeneralArea: "Test Park",
  petAttributes: attributes(),
  sightingAttributes: attributes(),
  petLatitude: 25.2,
  petLongitude: 55.3,
  sightingLatitude: 25.2,
  sightingLongitude: 55.3,
  lastSeenAt: new Date("2026-12-01T00:00:00Z"),
  seenAt: new Date("2026-12-02T00:00:00Z"),
  petRetentionUntil: new Date("2027-02-01T00:00:00Z"),
  sightingRetentionUntil: new Date("2027-01-01T00:00:00Z"),
};

describe("text scoring", () => {
  it("compares meaningful words rather than stop words", () => {
    expect(descriptionSimilarity("black cat with white chest", "white chest on a black cat")).toBe(1);
    expect(descriptionSimilarity("black cat", "ginger cat")).toBe(0);
    expect(descriptionSimilarity("the cat", "a cat")).toBe(0.5);
  });

  it("scores extracted colour, markings and size with neutral missing values", () => {
    expect(colourSimilarity(attributes(), attributes())).toBe(1);
    expect(colourSimilarity(attributes({ colours: ["black"] }), attributes({ colours: ["ginger"] }))).toBe(0);
    expect(colourSimilarity(null, attributes())).toBe(0.5);
    expect(markingsSimilarity(attributes(), attributes({ markings: ["chest white"] }))).toBe(1);
    expect(sizeSimilarity(attributes(), attributes({ size: "large" }))).toBe(0);
    expect(sizeSimilarity(attributes(), attributes({ size: "unknown" }))).toBe(0.5);
  });

  it("keeps every component bounded and combines all word and soft signals", () => {
    const perfect = { description: 1, colour: 1, markings: 1, size: 1, area: 1, distance: 1, time: 1 };
    expect(scoreText(perfect)).toBe(1);
    expect(scoreText({ description: 0, colour: 0, markings: 0, size: 0, area: 0, distance: 0, time: 0 })).toBe(0);
    expect(scoreText({ ...perfect, colour: 0 })).toBeCloseTo(0.8);
    expect(scoreText({ ...perfect, description: 2, time: -1 })).toBeCloseTo(0.85);
  });

  it("ranks the pet with matching words, attributes, place and time first", () => {
    const ranked = rankTextCandidates([
      {
        ...baseRow,
        petId: "00000000-0000-4000-8000-000000000001",
        petDescription: "Large ginger cat with a striped tail",
        petGeneralArea: "Far Test District",
        petAttributes: attributes({ colours: ["ginger"], markings: ["striped tail"], size: "large" }),
        petLatitude: 25.8,
        lastSeenAt: new Date("2025-01-01T00:00:00Z"),
      },
      { ...baseRow, petId: "00000000-0000-4000-8000-000000000002" },
    ]);
    expect(ranked.map(candidate => candidate.petId)).toEqual([
      "00000000-0000-4000-8000-000000000002",
      "00000000-0000-4000-8000-000000000001",
    ]);
    expect(ranked[0].score).toBeGreaterThan(ranked[1].score);
  });

  it("returns at most five deterministic, always-queued candidates", () => {
    const rows = Array.from({ length: 6 }, (_, index) => ({
      ...baseRow,
      petId: `00000000-0000-4000-8000-00000000000${6 - index}`,
    }));
    const ranked = rankTextCandidates(rows);
    expect(ranked).toHaveLength(5);
    expect(ranked.map(candidate => candidate.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(ranked.map(candidate => candidate.petId)).toEqual([
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000002",
      "00000000-0000-4000-8000-000000000003",
      "00000000-0000-4000-8000-000000000004",
      "00000000-0000-4000-8000-000000000005",
    ]);
    expect(ranked.every(candidate => candidate.action === "queue")).toBe(true);
    expect(ranked[0].retentionUntil).toBe("2027-01-01T00:00:00.000Z");
  });
});
