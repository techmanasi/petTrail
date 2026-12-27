import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "@/contracts/http";
import SightingPage from "./page";
import { SightingClient } from "./SightingClient";
import {
  buildPrivateLinkUrl,
  buildSightingFormData,
  extractRelayToken,
  readApiError,
  validateSightingForm,
} from "./helpers";
import type { SightingFormValues } from "./helpers";

let mockParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  useSearchParams: () => mockParams,
}));

const BASE_VALUES: SightingFormValues = {
  description: "Grey cat with a white tail tip near the bench.",
  generalArea: "Paper Park",
  seenAtLocal: "2026-12-26T09:00",
  latText: "12.34",
  lonText: "45.67",
  consentSightingReport: true,
  consentModelProcessing: false,
};

describe("U2 guest sighting report", () => {
  beforeEach(() => {
    mockParams = new URLSearchParams();
  });

  it("renders the guest sighting form with location picker and without requiring sign-up", () => {
    const pageHtml = renderToStaticMarkup(<SightingPage />);
    expect(pageHtml).toContain(">Saw an animal?</h1>");

    const html = renderToStaticMarkup(<SightingClient />);
    expect(html).toContain(">Saw an animal?</h1>");
    expect(html).toContain("No account needed");
    expect(html).toContain("Animal photo");
    expect(html).toContain("What did you see?");
    expect(html).toContain("General area or landmark");
    expect(html).toContain("Use my location");
    expect(html).toContain("No location chosen yet");
    expect(html).toContain("When did you see them?");
    expect(html).toContain("Send sighting");
  });

  it("renders the Sent screen with thread loading state when opened with a relay token or threadId", () => {
    mockParams = new URLSearchParams("threadId=00000000-0000-4000-8000-000000000051");
    const html = renderToStaticMarkup(<SightingClient />);
    expect(html).toContain(">Sent. Thank you.</h1>");
    expect(html).toContain("Possible match, not certain");
    expect(html).toContain("Loading messages...");
    expect(html).toContain("Quick replies");
    expect(html).toContain(">Yes<");
    expect(html).toContain(">No<");
  });

  it("renders loading state on Sent screen even when opened only with a relay token before threadId resolves", () => {
    mockParams = new URLSearchParams("token=tok-123");
    const html = renderToStaticMarkup(<SightingClient />);
    expect(html).toContain(">Sent. Thank you.</h1>");
    expect(html).toContain("Loading messages...");
  });

  it("requires a chosen location for text-only guest sightings and matches contract", () => {
    expect(validateSightingForm(BASE_VALUES, false)).toEqual({});

    const reportId = "00000000-0000-4000-8000-000000000041";
    const formData = buildSightingFormData({
      reportId,
      reportedPetId: null,
      values: BASE_VALUES,
      file: null,
    });

    const metadata = JSON.parse(formData.get("metadata") as string);
    expect(metadata.location).toEqual({ lat: 12.34, lon: 45.67 });
    expect(formData.get("file")).toBeNull();

    const parsed = api.reportSighting.request.safeParse({
      params: {},
      query: {},
      body: { metadata },
    });
    expect(parsed.success).toBe(true);
  });

  it("allows photo-only sightings with chosen coordinates and flyer reportedPetId", () => {
    const photoOnlyValues: SightingFormValues = {
      ...BASE_VALUES,
      description: "",
      consentModelProcessing: true,
    };
    expect(validateSightingForm(photoOnlyValues, true)).toEqual({});

    const file = new File(["synthetic"], "sighting.png", { type: "image/png" });
    const formData = buildSightingFormData({
      reportId: "00000000-0000-4000-8000-000000000042",
      reportedPetId: "00000000-0000-4000-8000-000000000001",
      values: photoOnlyValues,
      file,
    });

    const metadata = JSON.parse(formData.get("metadata") as string);
    expect(metadata.location).toEqual({ lat: 12.34, lon: 45.67 });
    expect(metadata.reportedPetId).toBe("00000000-0000-4000-8000-000000000001");
    expect(metadata.consents.map((c: { purpose: string }) => c.purpose)).toEqual([
      "sighting_report",
      "model_processing",
    ]);

    const parsed = api.reportSighting.request.safeParse({
      params: {},
      query: {},
      body: { metadata, file: formData.get("file") },
    });
    expect(parsed.success).toBe(true);
  });

  it("blocks submit without a chosen location and never invents (0, 0)", () => {
    const missingCoords: SightingFormValues = {
      ...BASE_VALUES,
      latText: "",
      lonText: "",
    };
    const missingErrors = validateSightingForm(missingCoords, false);
    expect(missingErrors.location).toBeDefined();
    expect(() =>
      buildSightingFormData({
        reportId: "00000000-0000-4000-8000-000000000043",
        reportedPetId: null,
        values: missingCoords,
        file: null,
      }),
    ).toThrow("Sighting location is required.");

    const nullIsland: SightingFormValues = {
      ...BASE_VALUES,
      latText: "0",
      lonText: "0",
    };
    const nullErrors = validateSightingForm(nullIsland, false);
    expect(nullErrors.location).toBeDefined();
    expect(() =>
      buildSightingFormData({
        reportId: "00000000-0000-4000-8000-000000000044",
        reportedPetId: null,
        values: nullIsland,
        file: null,
      }),
    ).toThrow("Sighting location is required.");
  });

  it("requires either description or photo, area text, valid coords, and consent", () => {
    const errors = validateSightingForm(
      {
        ...BASE_VALUES,
        description: "   ",
        generalArea: "",
        seenAtLocal: "",
        latText: "120",
        lonText: "",
        consentSightingReport: false,
      },
      false,
    );
    expect(errors.description).toBeDefined();
    expect(errors.generalArea).toBeDefined();
    expect(errors.seenAtLocal).toBeDefined();
    expect(errors.latText).toBeDefined();
    expect(errors.lonText).toBeDefined();
    expect(errors.consentSightingReport).toBeDefined();
  });

  it("extracts relay tokens, formats private link URLs, and handles HTTP 500 responses", async () => {
    expect(extractRelayToken("tok-123")).toBe("tok-123");
    expect(extractRelayToken("/sighting?token=tok-456")).toBe("tok-456");
    expect(extractRelayToken("https://example.invalid/sighting?token=tok-789")).toBe("tok-789");
    expect(buildPrivateLinkUrl("tok-123", "http://localhost:3100")).toBe(
      "http://localhost:3100/sighting?token=tok-123",
    );
    expect(buildPrivateLinkUrl("/sighting?token=tok-456", "http://localhost:3100")).toBe(
      "http://localhost:3100/sighting?token=tok-456",
    );

    const res = new Response("Internal Server Error", { status: 500 });
    expect(await readApiError(res, "Could not send sighting")).toBe(
      "Could not send sighting (HTTP 500).",
    );
  });

  it("does not define OMITTED_LOCATION, follows design rules, never calls messages 'free', and never says 'matched'", () => {
    const files = [
      "app/sighting/page.tsx",
      "app/sighting/SightingClient.tsx",
      "app/sighting/helpers.ts",
    ];
    const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

    for (const rel of files) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      expect(content, `${rel} must not contain OMITTED_LOCATION`).not.toContain("OMITTED_LOCATION");
      expect(content, `${rel} must not hardcode hex colours`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(content, `${rel} must not use gradients`).not.toMatch(/gradient\s*\(/i);
      expect(content, `${rel} must not use shadows`).not.toMatch(/\b(box|text|drop)-shadow\b/i);
      expect(content, `${rel} must not contain emoji`).not.toMatch(emojiRegex);
      expect(content, `${rel} must never use the word 'free'`).not.toMatch(/\bfree\b/i);
      expect(content, `${rel} must not say 'matched'`).not.toMatch(/\bmatched\b/i);
    }
  });
});
