import { describe, expect, it } from "vitest";
import type { ExtractedAttributes } from "@/contracts/domain";
import {
  colourSimilarity,
  distanceSimilarity,
  photoAction,
  rankPhotoCandidates,
  scorePhoto,
  timeSimilarity,
} from "./scoring";
import type { PhotoCandidateInput } from "./scoring";

const attributes = (colours: string[]): ExtractedAttributes => ({
  species: "cat",
  colours,
  markings: ["white chest"],
  size: "small",
});

const baseRow: PhotoCandidateInput = {
  petId: "00000000-0000-4000-8000-000000000001",
  cosine: 0.8,
  falseAlertRate: 0.1,
  petAttributes: attributes(["black", "white"]),
  sightingAttributes: attributes(["black", "white"]),
  petLatitude: 25.2,
  petLongitude: 55.3,
  sightingLatitude: 25.2,
  sightingLongitude: 55.3,
  lastSeenAt: new Date("2026-12-01T00:00:00Z"),
  seenAt: new Date("2026-12-02T00:00:00Z"),
  petRetentionUntil: new Date("2027-02-01T00:00:00Z"),
  sightingRetentionUntil: new Date("2027-01-01T00:00:00Z"),
};

describe("photo scoring", () => {
  it("combines cosine with bounded soft weights", () => {
    expect(scorePhoto({ cosine: 1, colour: 1, distance: 1, time: 1 })).toBe(1);
    expect(scorePhoto({ cosine: 0, colour: 0, distance: 0, time: 0 })).toBe(0);
    expect(scorePhoto({ cosine: -1, colour: 2, distance: 1, time: 1 })).toBe(0.2);
    expect(scorePhoto({ cosine: 0.8, colour: 1, distance: 1, time: 1 })).toBeCloseTo(0.84);
    expect(scorePhoto({ cosine: 0.8, colour: 0, distance: 0, time: 0 })).toBeCloseTo(0.64);
  });

  it("treats missing colour as neutral and mismatches as a soft penalty", () => {
    expect(colourSimilarity(attributes(["black", "white"]), attributes(["white", "black"]))).toBe(1);
    expect(colourSimilarity(attributes(["black"]), attributes(["ginger"]))).toBe(0);
    expect(colourSimilarity(null, attributes(["ginger"]))).toBe(0.5);
    expect(colourSimilarity(attributes([]), attributes([]))).toBe(0.5);
  });

  it("decays distance and elapsed time without excluding old or distant pets", () => {
    expect(distanceSimilarity(0)).toBe(1);
    expect(distanceSimilarity(10_000)).toBeGreaterThan(0);
    expect(distanceSimilarity(10_000)).toBeLessThan(distanceSimilarity(1_000));
    expect(timeSimilarity(-100)).toBe(1);
    expect(timeSimilarity(90 * 24 * 60 * 60)).toBeGreaterThan(0);
    expect(timeSimilarity(90 * 24 * 60 * 60)).toBeLessThan(timeSimilarity(24 * 60 * 60));
  });

  it("uses the owner's provisional threshold for push versus queue", () => {
    expect(photoAction(0.91, 0.1)).toBe("push");
    expect(photoAction(0.9, 0.1)).toBe("queue");
    expect(photoAction(0.6, 0.1)).toBe("queue");
    expect(photoAction(0.6, 0.5)).toBe("push");
  });

  it("allows soft evidence to change ranking without a hard filter", () => {
    const ranked = rankPhotoCandidates([
      { ...baseRow, petId: "00000000-0000-4000-8000-000000000001", cosine: 0.8,
        petAttributes: attributes(["black"]), sightingAttributes: attributes(["ginger"]),
        sightingLatitude: 25.3, lastSeenAt: new Date("2025-01-01T00:00:00Z") },
      { ...baseRow, petId: "00000000-0000-4000-8000-000000000002", cosine: 0.7 },
    ]);
    expect(ranked[0].petId).toBe("00000000-0000-4000-8000-000000000002");
    expect(ranked).toHaveLength(2);
  });

  it("returns a deterministic top five with contiguous ranks and earliest retention", () => {
    const rows = Array.from({ length: 6 }, (_, index) => ({
      ...baseRow,
      petId: `00000000-0000-4000-8000-00000000000${6 - index}`,
    }));
    const ranked = rankPhotoCandidates(rows);
    expect(ranked).toHaveLength(5);
    expect(ranked.map(candidate => candidate.rank)).toEqual([1, 2, 3, 4, 5]);
    expect(ranked.map(candidate => candidate.petId)).toEqual([
      "00000000-0000-4000-8000-000000000001",
      "00000000-0000-4000-8000-000000000002",
      "00000000-0000-4000-8000-000000000003",
      "00000000-0000-4000-8000-000000000004",
      "00000000-0000-4000-8000-000000000005",
    ]);
    expect(ranked[0].retentionUntil).toBe("2027-01-01T00:00:00.000Z");
  });
});
