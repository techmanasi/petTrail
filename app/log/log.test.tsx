import { PNG } from "pngjs";
import jsQR from "jsqr";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Pet } from "@/contracts/domain";
import pets from "@/fixtures/pets.json";
import { AgentLogView } from "./AgentLogView";
import type { Diary } from "./log-utils";
import { absoluteUrl, fetchDiary, formatTime, sharePath, sightingPath } from "./log-utils";
import { createQrDataUrl } from "./qr";

function decodeQrDataUrl(dataUrl: string): string {
  const encoded = dataUrl.split(",")[1];
  if (!encoded) throw new Error("Expected a PNG data URL");
  const png = PNG.sync.read(Buffer.from(encoded, "base64"));
  const result = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  if (!result) throw new Error("QR code did not decode");
  return result.data;
}

const pet = Pet.parse(pets[0]);

const diary: Diary = {
  pet,
  candidates: [],
  radiusMetres: 400,
  center: { lat: 12.34, lon: 45.67 },
  confirmedTrail: [],
  steps: [
    {
      id: "00000000-0000-4000-8000-000000000101",
      runId: "00000000-0000-4000-8000-000000000201",
      sequence: 1,
      createdAt: "2026-12-26T09:14:00Z",
      tool: "extract",
      summary: "Extracted grey cat with a white tail tip from the sighting description.",
    },
    {
      id: "00000000-0000-4000-8000-000000000102",
      runId: "00000000-0000-4000-8000-000000000201",
      sequence: 2,
      createdAt: "2026-12-26T09:15:00Z",
      tool: "match",
      summary: "Queued one possible match for owner review; no alert sent.",
    },
  ],
  latestDrafts: {
    searchPlan: "Check Paper Park north bench at dawn and dusk.",
    alert: "Possible match near Paper Park, not certain. Please check the sighting.",
    flyer: "Lost cat. Small grey cat with a white tail tip. Paper Park.",
  },
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("agent log view", () => {
  it("shows timed agent steps, drafts, share link, QR preview and print action", () => {
    const html = renderToStaticMarkup(
      <AgentLogView
        petId={pet.id}
        origin="https://pettrail.test"
        state={{ status: "ready", diary }}
      />,
    );
    expect(html).toContain("Agent log");
    expect(html).toContain("extract");
    expect(html).toContain("09:14");
    expect(html).toContain("Extracted grey cat with a white tail tip");
    expect(html).toContain("match");
    expect(html).toContain("Queued one possible match");
    expect(html).toContain("Search plan");
    expect(html).toContain("Check Paper Park north bench at dawn and dusk.");
    expect(html).toContain("Alert");
    expect(html).toContain("Flyer text");
    expect(html).toContain("Possible match, not certain");
    expect(html).toContain(`value="https://pettrail.test${sharePath(pet.id)}"`);
    expect(html).toContain(`href="/flyer/${pet.id}"`);
    expect(html).toContain("Print flyer with QR");
    expect(html).toContain("Preparing QR preview");
    expect(html).toContain("Shares the general area only. No phone number or exact location is shown.");
    expect(html).not.toMatch(/matched\b/i);
  });

  it("renders loading, empty, error and copied states", () => {
    const loading = renderToStaticMarkup(
      <AgentLogView petId={pet.id} origin={null} state={{ status: "loading" }} />,
    );
    expect(loading).toContain("Loading agent log");

    const empty = renderToStaticMarkup(
      <AgentLogView
        petId={pet.id}
        origin={null}
        state={{ status: "ready", diary: { ...diary, steps: [], latestDrafts: null } }}
      />,
    );
    expect(empty).toContain("No agent steps yet.");
    expect(empty).toContain("No drafts yet.");

    const error = renderToStaticMarkup(
      <AgentLogView
        petId={pet.id}
        origin={null}
        state={{ status: "error", message: "Only this pet's owner can see the agent log." }}
        onRetry={() => {}}
      />,
    );
    expect(error).toContain('role="alert"');
    expect(error).toContain("Only this pet&#x27;s owner can see the agent log.");
    expect(error).toContain("Try again");

    const copied = renderToStaticMarkup(
      <AgentLogView petId={pet.id} origin={null} state={{ status: "ready", diary }} copied />,
    );
    expect(copied).toContain("Link copied.");

    const copyFailed = renderToStaticMarkup(
      <AgentLogView petId={pet.id} origin={null} state={{ status: "ready", diary }} copied={false} />,
    );
    expect(copyFailed).toContain("Could not copy.");
  });

  it("generates a QR that decodes to the sighting form URL", async () => {
    const url = absoluteUrl("https://pettrail.test", sightingPath(pet.id));
    expect(url).toBe(`https://pettrail.test/sighting?petId=${pet.id}`);
    const dataUrl = await createQrDataUrl(url);
    expect(dataUrl.startsWith("data:image/png;base64,")).toBe(true);
    expect(decodeQrDataUrl(dataUrl)).toBe(url);
  });

  it("formats UTC times and reads the owner HQ route", async () => {
    expect(formatTime("2026-12-26T09:14:00Z")).toBe("09:14");
    expect(formatTime("not-a-time")).toBe("--:--");

    const fetchMock = vi.fn(async () => new Response(JSON.stringify(diary), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(fetchDiary(pet.id)).resolves.toEqual(diary);
    expect(fetchMock).toHaveBeenCalledWith(`/api/matches/pets/${pet.id}`, {
      signal: undefined,
      cache: "no-store",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ code: "forbidden", message: "Nope" }), { status: 403 })),
    );
    await expect(fetchDiary(pet.id)).rejects.toThrow("Only this pet's owner can see the agent log.");
  });
});
