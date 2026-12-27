// U3 tests: the owner HQ view and the search-area fallback list render from
// contract-shaped fixtures without any network. The map itself only starts in
// a browser effect, so server rendering must stay safe.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import type { ApiResponse } from "@/contracts/http";
import { HqView, OwnerHq } from "./owner-hq";
import { SearchAreaList } from "./search-map";

const PET: ApiResponse<"ownerHq">["pet"] = {
  id: "00000000-0000-4000-8000-000000000001",
  ownerId: "00000000-0000-4000-8000-000000000011",
  name: "Pip",
  species: "cat",
  outdoorAccess: "indoor",
  description: "Grey cat with a white tail tip.",
  attributes: { species: "cat", colours: ["grey"], markings: ["white tail tip"], size: "small" },
  lastSeen: { lat: 12.34, lon: 45.67 },
  lastSeenAt: "2026-12-26T08:00:00Z",
  generalArea: "Paper Park",
  status: "lost",
  falseAlertRate: 0.1,
  retentionUntil: "2027-01-31T00:00:00Z",
};

const CANDIDATE: ApiResponse<"ownerHq">["candidates"][number] = {
  id: "00000000-0000-4000-8000-0000000000aa",
  petId: PET.id,
  sighting: {
    id: "00000000-0000-4000-8000-0000000000bb",
    description: "Grey cat near the north bench.",
    generalArea: "Paper Park",
    seenAt: "2026-12-26T09:14:00Z",
    photoIds: [],
    decision: "pending",
    location: { lat: 12.34, lon: 45.68 },
  },
  score: 0.82,
  method: "photo",
  rank: 1,
};

function diaryFixture(candidates = [CANDIDATE]): ApiResponse<"ownerHq"> {
  return {
    pet: PET,
    candidates,
    radiusMetres: 400,
    center: { lat: 12.34, lon: 45.67 },
    confirmedTrail: [],
    steps: [],
    latestDrafts: null,
  };
}

describe("Owner HQ (U3)", () => {
  it("shows the loading state before the ownerHq response arrives", () => {
    const html = renderToStaticMarkup(<OwnerHq petId={PET.id} />);
    expect(html).toContain("Owner HQ");
    expect(html).toContain("Loading");
  });

  it("renders the pet header, map section, diary and settings from the ownerHq response", () => {
    const html = renderToStaticMarkup(<HqView data={diaryFixture()} />);
    expect(html).toContain("Pip");
    expect(html).toContain("Owner HQ · lost · Paper Park");
    expect(html).toContain("Search area");
    expect(html).toContain("Search diary");
    expect(html).toContain("Grey cat near the north bench.");
    expect(html).toContain("Waiting for owner");
    expect(html).toContain("Check sighting #1");
    expect(html).toContain("Search settings");
    expect(html).toContain("Similarity alert threshold (%)");
    // The stored rate of 0.1 is shown as the similarity a photo must exceed.
    expect(html).toContain('value="90"');
    expect(html).toContain("Save threshold");
    expect(html).toContain("Mark as found");
    expect(html).toContain("/pet/" + PET.id + "/photos");
    expect(html).toContain("Add a photo");
  });

  it("shows the empty diary state when there are no candidates", () => {
    const html = renderToStaticMarkup(<HqView data={diaryFixture([])} />);
    expect(html).toContain("No sightings yet.");
  });
});

describe("Search area fallback list (U3)", () => {
  it("renders the ring, pins with status words and coordinates when tiles fail", () => {
    const html = renderToStaticMarkup(<SearchAreaList data={diaryFixture()} candidates={[CANDIDATE]} />);
    expect(html).toContain("shown as a list");
    expect(html).toContain("Search ring 400 m");
    expect(html).toContain("centred on Paper Park");
    expect(html).toContain("Sighting 1");
    expect(html).toContain("Waiting for owner");
    expect(html).toContain("12.34, 45.68");
    expect(html).toContain("point rounded until you confirm");
  });

  it("rounds the ring and stops saying anything waits for the owner after reunion", () => {
    const data = diaryFixture();
    const html = renderToStaticMarkup(<SearchAreaList
      data={{ ...data, radiusMetres: 39.00720627314815, pet: { ...data.pet, status: "reunited" } }} candidates={[CANDIDATE]} />);
    expect(html).toContain("Search ring 39 m");
    expect(html).not.toContain("39.007");
    expect(html).not.toMatch(/waiting for/i);
    expect(html).toContain("not checked");
  });

  it("says the zone does not move on a confirmed sighting when there is no ring yet", () => {
    const html = renderToStaticMarkup(
      <SearchAreaList data={{ ...diaryFixture([]), radiusMetres: null }} candidates={[]} onRetry={() => {}} />,
    );
    expect(html).toContain("No search ring yet");
    expect(html).toContain("The zone moves only on a confirmed sighting.");
    expect(html).toContain("Try map again");
  });
});
