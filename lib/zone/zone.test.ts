import { describe, expect, it } from "vitest";
import { searchRadius } from "./index";
import { radiusRequest } from "@/contracts/zone";

const radius = (species: string, outdoorAccess: string, elapsedHours: number) =>
  searchRadius(radiusRequest.parse({ species, outdoorAccess, elapsedHours }));

describe("searchRadius per species", () => {
  it("grows an indoor cat from 39 m to 137 m over 7 days", () => {
    expect(radius("cat", "indoor", 0)).toBe(39);
    expect(radius("cat", "indoor", 84)).toBe(88);
    expect(radius("cat", "indoor", 168)).toBe(137);
  });

  it("grows an outdoor cat from 300 m to 1609 m over 7 days", () => {
    expect(radius("cat", "outdoor", 0)).toBe(300);
    expect(radius("cat", "outdoor", 84)).toBe(954.5);
    expect(radius("cat", "outdoor", 168)).toBe(1609);
  });

  it("grows a cat of unknown access from 50 m to 500 m over 7 days", () => {
    expect(radius("cat", "unknown", 0)).toBe(50);
    expect(radius("cat", "unknown", 84)).toBe(275);
    expect(radius("cat", "unknown", 168)).toBe(500);
  });

  it("grows a dog from 122 m to 1600 m over 3 days", () => {
    expect(radius("dog", "indoor", 0)).toBe(122);
    expect(radius("dog", "unknown", 36)).toBe(861);
    expect(radius("dog", "outdoor", 72)).toBe(1600);
  });

  it("returns no radius for birds, other animals and unknown species", () => {
    for (const species of ["bird", "other", "unknown"]) {
      for (const outdoorAccess of ["indoor", "outdoor", "unknown"]) {
        expect(radius(species, outdoorAccess, 24)).toBeNull();
      }
    }
  });
});

describe("clamping and restart", () => {
  it("clamps at the end radius once the curve has completed", () => {
    expect(radius("cat", "indoor", 168 * 30)).toBe(137);
    expect(radius("dog", "unknown", 72 * 365)).toBe(1600);
  });

  it("restarts from the start radius when the zone re-centres", () => {
    // The owner confirms a sighting after a week: the caller passes elapsed hours
    // measured from that confirmation, so the radius starts over.
    expect(radius("cat", "outdoor", 168)).toBe(1609);
    expect(radius("cat", "outdoor", 0)).toBe(300);
    expect(radius("dog", "unknown", 720)).toBe(1600);
    expect(radius("dog", "unknown", 0)).toBe(122);
  });

  it("rejects negative elapsed hours", () => {
    expect(radiusRequest.safeParse({ species: "dog", outdoorAccess: "unknown", elapsedHours: -1 }).success).toBe(false);
  });
});
