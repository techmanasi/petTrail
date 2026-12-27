// U4 tests: the match review view renders from a contract-shaped fixture, and
// the confirm and reject calls hit exactly the routes and bodies the
// contracts/http.ts api declares.
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api, type ApiResponse } from "@/contracts/http";
import { requestOwner } from "@/app/pet/owner-resource";
import { confirmMatch, MatchReview, ReviewView } from "./match-review";

const REVIEW: ApiResponse<"review"> = {
  id: "00000000-0000-4000-8000-0000000000aa",
  petId: "00000000-0000-4000-8000-000000000001",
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
  pet: {
    id: "00000000-0000-4000-8000-000000000001",
    name: "Pip",
    species: "cat",
    description: "Grey cat with a white tail tip.",
    generalArea: "Paper Park",
    photoIds: [],
  },
  ownershipQuestion: "Does the cat have a white tip on its tail?",
};

const CONFIRMED: ApiResponse<"confirm"> = {
  id: REVIEW.id,
  petId: REVIEW.petId,
  sighting: REVIEW.sighting,
  score: REVIEW.score,
  method: REVIEW.method,
  rank: REVIEW.rank,
};

afterEach(() => vi.unstubAllGlobals());

describe("Match review (U4)", () => {
  it("shows the loading state before the review response arrives", () => {
    const html = renderToStaticMarkup(<MatchReview candidateId={REVIEW.id} />);
    expect(html).toContain("Check a match");
    expect(html).toContain("Loading");
  });

  it("renders both photos side by side, the caution note and the ownership question", () => {
    const html = renderToStaticMarkup(<ReviewView data={REVIEW} />);
    expect(html).toContain("Is this Pip?");
    expect(html).toContain("Possible match, not certain");
    expect(html).toContain("Owner photo");
    expect(html).toContain("Sighting photo");
    expect(html).toContain("Look carefully before you answer.");
    expect(html).toContain("Ownership question");
    expect(html).toContain("Does the cat have a white tip on its tail?");
    expect(html).toContain("Your answer");
    expect(html).toContain("Yes, that&#x27;s Pip");
    expect(html).toContain("Not my cat");
    expect(html).toContain("82% similar");
    expect(html).toContain("rank 1");
    expect(html).not.toContain("of 5");
    expect(html).toContain("point rounded until you confirm");
  });

  it("never shows the reporter's contact details before the check", () => {
    const html = renderToStaticMarkup(<ReviewView data={REVIEW} />);
    expect(html).toContain("contact details stay private until you confirm");
    expect(html).not.toMatch(/phone|email|@/i);
  });

  it("shows photo fallback captions when either side has no photo", () => {
    const textOnly: ApiResponse<"review"> = {
      ...REVIEW,
      method: "text",
      sighting: { ...REVIEW.sighting, photoIds: ["00000000-0000-4000-8000-0000000000cc"] },
    };
    const html = renderToStaticMarkup(<ReviewView data={textOnly} />);
    expect(html).toContain("Description check");
    expect(html).toContain("No photo added");
  });

  it("sends confirm as the contract declares: POST with the ownership answer", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify(CONFIRMED), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const confirmed = await requestOwner(api.confirm, REVIEW.id, {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ answer: "Yes, the white tail tip is hers." }),
    });
    expect(confirmed.id).toBe(REVIEW.id);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/api/matches/00000000-0000-4000-8000-0000000000aa/confirm");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ answer: "Yes, the white tail tip is hers." });
  });

  it("says the answer does not match only for a failed ownership check", async () => {
    const reply = (status: number, body: unknown) => vi.stubGlobal("fetch", vi.fn(async () =>
      new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } })));
    reply(403, { code: "ownership_check_failed", message: "The ownership answer is not correct." });
    expect(await confirmMatch(REVIEW.id, "wrong")).toBe("That answer does not match");
    reply(403, { code: "forbidden", message: "You do not own this pet." });
    expect(await confirmMatch(REVIEW.id, "wrong")).toBe("Could not save your decision. Try again.");
    reply(200, CONFIRMED);
    expect(await confirmMatch(REVIEW.id, "right")).toBeNull();
  });

  it("sends reject as the contract declares: POST with no body", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const rejected = await requestOwner(api.reject, REVIEW.id);
    expect(rejected).toEqual({ ok: true });
    const [path, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(path).toBe("/api/matches/00000000-0000-4000-8000-0000000000aa/reject");
    expect(init.method).toBe("POST");
    expect(init.body).toBeUndefined();
  });
});
