import fs from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
import type { ApiResponse } from "@/contracts/http";
import { Screen } from "@/ui";
import { buildPrivateLinkUrl } from "@/app/sighting/helpers";
import { AgentLogView } from "@/app/log/AgentLogView";
import { FlyerScreen } from "@/app/flyer/FlyerScreen";
import { HqView } from "./[petId]/owner-hq";
import { loadOwnerThreads, ThreadView } from "./[petId]/owner-messages";
import { loadMyPets, MyPetsView } from "./my-pets";

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const pet: ApiResponse<"ownerHq">["pet"] = {
  id: uuid(1), ownerId: uuid(2), name: "Pip", species: "cat", outdoorAccess: "indoor", description: "Grey cat.",
  attributes: null, lastSeen: { lat: 12.34, lon: 45.67 }, lastSeenAt: "2026-12-26T08:00:00Z",
  generalArea: "Paper Park", status: "lost", falseAlertRate: 0.1, retentionUntil: "2027-01-31T00:00:00Z",
};
const diary = (status: typeof pet.status): ApiResponse<"ownerHq"> => ({
  pet: { ...pet, status }, radiusMetres: 100, center: pet.lastSeen, confirmedTrail: [], steps: [], latestDrafts: null,
  candidates: [{ id: uuid(3), petId: pet.id, score: 0.5, method: "text", rank: 1, sighting: {
    id: uuid(4), description: "Grey cat by a bench.", generalArea: "Paper Park", seenAt: "2026-12-26T09:00:00Z",
    photoIds: [], decision: "pending", location: { lat: 12.34, lon: 45.67 } } }],
});

afterEach(() => vi.unstubAllGlobals());

describe("My pets page", () => {
  it("offers log in and sign up when signed out, without native validation", () => {
    const html = renderToStaticMarkup(<MyPetsView state={{ status: "signedOut" }} onChanged={() => {}} />);
    expect(html).toContain("Log in");
    expect(html).toContain("Sign up");
    expect(html.toLowerCase()).toContain("novalidate");
  });

  it("links each of the owner's pets to its HQ", () => {
    const html = renderToStaticMarkup(<MyPetsView state={{ status: "ready", pets: [pet] }} onChanged={() => {}} />);
    expect(html).toContain(`href="/pet/${pet.id}"`);
  });

  it("treats a missing session as signed out", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json(null)));
    expect(await loadMyPets()).toEqual({ status: "signedOut" });
  });
});

describe("Owner HQ links and found state", () => {
  it("links to the log, share page and flyer while the pet is lost", () => {
    const html = renderToStaticMarkup(<HqView data={diary("lost")} />);
    for (const href of [`/log/${pet.id}`, `/share/${pet.id}`, `/flyer/${pet.id}`]) expect(html).toContain(`href="${href}"`);
    expect(html).toContain("Check sighting #1");
    expect(html).toContain("Mark as found");
  });

  it("shows the reunited state with no pending check or public links", () => {
    const html = renderToStaticMarkup(<HqView data={diary("reunited")} />);
    expect(html).toContain("Reunited");
    expect(html).not.toContain("Check sighting");
    expect(html).not.toContain("Mark as found");
    expect(html).not.toContain(`href="/flyer/${pet.id}"`);
  });

  it("gives the log and flyer a way back", () => {
    const log = renderToStaticMarkup(<AgentLogView petId={pet.id} state={{ status: "loading" }} origin={null} />);
    const flyer = renderToStaticMarkup(<FlyerScreen petId={pet.id} />);
    for (const html of [log, flyer]) {
      expect(html).toContain("Back to Owner HQ");
      expect(html).toContain(`href="/pet/${pet.id}"`);
    }
  });
});

describe("Owner messages", () => {
  it("loads only threads for this pet's sightings", async () => {
    const fetchMock = vi.fn(async (url: string) => url === "/api/relay/threads"
      ? Response.json([{ threadId: uuid(5), sightingId: uuid(4) }, { threadId: uuid(6), sightingId: uuid(9) }, { threadId: uuid(7), sightingId: null }])
      : Response.json({ id: uuid(5), balance: null, messages: [] }));
    vi.stubGlobal("fetch", fetchMock);
    expect((await loadOwnerThreads([uuid(4)])).map(item => [item.sighting, item.thread.id])).toEqual([[1, uuid(5)]]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("labels messages from the owner's side", () => {
    const html = renderToStaticMarkup(<ThreadView sighting={1} thread={{ id: uuid(5), balance: null, messages: [
      { id: uuid(10), sender: "reporter", body: "Seen by the bench", createdAt: "2026-12-26T09:00:00Z" },
      { id: uuid(11), sender: "owner", body: "Thank you", createdAt: "2026-12-26T09:05:00Z" },
    ] }} />);
    expect(html).toMatch(/pt-message-other.*Finder.*Seen by the bench/);
    expect(html).toMatch(/pt-message-own.*You.*Thank you/);
  });
});

describe("shared fixes", () => {
  it("turns off native validation on screen forms", () => {
    expect(renderToStaticMarkup(<Screen onSubmit={() => {}}>x</Screen>).toLowerCase()).toContain("novalidate");
  });

  it("gives the finder a private link that opens a page", () => {
    expect(buildPrivateLinkUrl("/api/relay/access?token=abc", "http://x.test")).toBe("http://x.test/sighting?token=abc");
  });

  it("shows focus on consent rows and hides the flyer photo caption", () => {
    expect(fs.readFileSync("ui/components.css", "utf8")).toContain(".pt-consent:has(input:focus-visible)");
    expect(fs.readFileSync("app/flyer/flyer.css", "utf8")).toMatch(/\.pt-flyer-photo \.pt-photo-slot-bar \{\s*display: none/);
  });
});
