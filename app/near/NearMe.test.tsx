import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FoundCard } from "./NearMe";

const id = "00000000-0000-4000-8000-000000000001";
const pet = { id, name: "Pip", species: "cat" as const, publicDescription: "small grey cat", generalArea: "Paper Park", photoIds: [], approvedFlyerText: null };
const at = "2026-12-27T10:00:00.000Z";

describe("Lost near me card", () => {
  it("says in words which sightings are confirmed, and links to report one", () => {
    const html = renderToStaticMarkup(<FoundCard found={{ pet, lastSeenAt: at, lostNear: false, sightings: [
      { generalArea: "North gate", seenAt: at, confirmed: true }, { generalArea: null, seenAt: at, confirmed: false },
    ] }} />);
    expect(html).toContain("Confirmed sighting");
    expect(html).toContain("Possible sighting, not confirmed");
    expect(html).not.toMatch(/matched/i);
    expect(html).toContain(`/sighting?petId=${id}`);
    expect(html).toContain(`/share/${id}`);
  });
});
