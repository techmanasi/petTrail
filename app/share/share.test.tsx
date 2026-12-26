import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/contracts/http";
import { ShareView } from "./ShareView";
import type { PublicPetView } from "./share-utils";
import { fetchPublicPet, sightingPath } from "./share-utils";

const petId = "00000000-0000-4000-8000-000000000001";

const publicPet: PublicPetView = api.publicPet.response.parse({
  id: petId,
  name: "Pip",
  species: "cat",
  publicDescription: "small grey cat — white tail tip",
  generalArea: "Paper Park",
  photoIds: [],
  approvedFlyerText: null,
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("share view", () => {
  it("shows only the general area and public pet projection, never private details", () => {
    const withPrivateExtras = {
      ...publicPet,
      description: "Private intake prose at 27 Paper Lantern Lane, call +1 202 555 0148",
      lastSeen: { lat: 12.34, lon: 45.67 },
    } as PublicPetView;
    const html = renderToStaticMarkup(
      <ShareView state={{ status: "ready", pet: withPrivateExtras, photo: { status: "none" } }} />,
    );
    expect(html).toContain("Pip");
    expect(html).toContain("Lost cat");
    expect(html).toContain("Paper Park");
    expect(html).toContain("small grey cat — white tail tip");
    expect(html).toContain("pt-share-desc-large");
    expect(html).toContain(`href="${sightingPath(petId)}"`);
    expect(html).toContain("Report a sighting");
    expect(html).toContain("general area");
    expect(html).not.toContain("+1 202");
    expect(html).not.toContain("Paper Lantern Lane");
    expect(html).not.toContain("12.34");
    expect(html).not.toContain("45.67");
    expect(html).not.toContain("lastSeen");
    expect(html).not.toMatch(/matched\b/i);
  });

  it("renders photo loading, ready, error and approved flyer copy states", () => {
    const loadingPhoto = renderToStaticMarkup(
      <ShareView state={{ status: "ready", pet: publicPet, photo: { status: "loading" } }} />,
    );
    expect(loadingPhoto).toContain("Loading photo");
    expect(loadingPhoto).toContain("pt-share-desc");

    const readyPhoto = renderToStaticMarkup(
      <ShareView
        state={{
          status: "ready",
          pet: { ...publicPet, approvedFlyerText: "Lost pet. Please report possible sightings." },
          photo: { status: "ready", url: "blob:synthetic-photo" },
        }}
      />,
    );
    expect(readyPhoto).toContain("<img");
    expect(readyPhoto).toContain('src="blob:synthetic-photo"');
    expect(readyPhoto).toContain("Lost pet. Please report possible sightings.");
    expect(readyPhoto).not.toContain("pt-share-desc-large");

    const failedPhoto = renderToStaticMarkup(
      <ShareView state={{ status: "ready", pet: publicPet, photo: { status: "error" } }} />,
    );
    expect(failedPhoto).toContain("Photo unavailable");
    expect(failedPhoto).toContain("Photo could not be loaded.");
  });

  it("renders loading and error states with a retry action", () => {
    const loading = renderToStaticMarkup(<ShareView state={{ status: "loading" }} />);
    expect(loading).toContain("Loading lost pet");
    expect(loading).not.toContain("Report a sighting");

    const error = renderToStaticMarkup(
      <ShareView state={{ status: "error", message: "This share page is not available." }} onRetry={() => {}} />,
    );
    expect(error).toContain('role="alert"');
    expect(error).toContain("This share page is not available.");
    expect(error).toContain("Try again");
  });

  it("calls the public share route and maps 404 to a clear message", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(publicPet), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchPublicPet(petId)).resolves.toEqual(publicPet);
    expect(fetchMock).toHaveBeenCalledWith(`/api/matches/share/${petId}`, {
      signal: undefined,
      cache: "no-store",
    });

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ code: "not_found", message: "Missing" }), { status: 404 })));
    await expect(fetchPublicPet(petId)).rejects.toThrow("This share page is not available.");
  });
});
