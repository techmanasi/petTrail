import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { api } from "@/contracts/http";
import LostPage from "./page";
import { LostReportClient } from "./LostReportClient";
import {
  buildCreatePetPayload,
  buildPetPhotoFormData,
  localDateTimeToIso,
  readApiError,
  validateLostForm,
} from "./helpers";
import type { LostFormValues } from "./helpers";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
}));

const BASE_VALUES: LostFormValues = {
  name: "Miso",
  species: "cat",
  outdoorAccess: "indoor",
  description: "Grey cat with a white tail tip.",
  generalArea: "Paper Park",
  lastSeenAtLocal: "2026-12-26T08:00",
  latText: "12.34",
  lonText: "45.67",
  ownershipQuestion: "Which paw has a white mark?",
  ownershipAnswer: "Front left",
  consentLostReport: true,
  consentModelProcessing: false,
};

describe("U1 lost pet report", () => {
  it("renders the Lost masthead, inline account section, optional photo slots, location picker, and labelled fields", () => {
    const pageHtml = renderToStaticMarkup(<LostPage />);
    expect(pageHtml).toContain(">Lost</h1>");

    const html = renderToStaticMarkup(<LostReportClient />);
    expect(html).toContain(">Lost</h1>");
    expect(html).toContain("Owner account");
    expect(html).toContain("Create account");
    expect(html).toContain("Log in");
    expect(html).toContain("Face");
    expect(html).toContain("Side");
    expect(html).toContain("Mark");
    expect(html).toContain("Pet name");
    expect(html).toContain("Description");
    expect(html).toContain("General area");
    expect(html).toContain("Use my location");
    expect(html).toContain("No location chosen yet");
    expect(html).toContain("Ownership question");
    expect(html).toContain("Save lost report");
    expect(html).toContain("A description is enough");
  });

  it("validates description-only submission without photos and builds a contract-compliant createPet payload", () => {
    expect(validateLostForm(BASE_VALUES)).toEqual({});

    const payload = buildCreatePetPayload(BASE_VALUES);
    const parsed = api.createPet.request.safeParse({
      params: {},
      query: {},
      body: payload,
    });
    expect(parsed.success).toBe(true);
    expect(payload.consents.map((c) => c.purpose)).toEqual(["lost_report"]);

    const withModel = buildCreatePetPayload({
      ...BASE_VALUES,
      consentModelProcessing: true,
    });
    expect(withModel.consents.map((c) => c.purpose)).toEqual([
      "lost_report",
      "model_processing",
    ]);
  });

  it("builds a contract-compliant multipart photo upload payload for adding photos later", () => {
    const file = new File(["synthetic"], "miso.png", { type: "image/png" });
    const formData = buildPetPhotoFormData(file);
    const rawMeta = formData.get("metadata");
    const rawFile = formData.get("file");

    expect(typeof rawMeta).toBe("string");
    const parsed = api.addPetPhoto.request.safeParse({
      params: { petId: "00000000-0000-4000-8000-000000000001" },
      query: {},
      body: {
        metadata: JSON.parse(rawMeta as string),
        file: rawFile,
      },
    });
    expect(parsed.success).toBe(true);
  });

  it("blocks submit until a point is chosen and never allows (0, 0) or out-of-range coordinates", () => {
    const missingLocation = validateLostForm({
      ...BASE_VALUES,
      latText: "",
      lonText: "",
    });
    expect(missingLocation.location).toBeDefined();
    expect(() =>
      buildCreatePetPayload({ ...BASE_VALUES, latText: "", lonText: "" }),
    ).toThrow("Last-seen location is required.");

    const nullIsland = validateLostForm({
      ...BASE_VALUES,
      latText: "0",
      lonText: "0",
    });
    expect(nullIsland.location).toBeDefined();
    expect(() =>
      buildCreatePetPayload({ ...BASE_VALUES, latText: "0", lonText: "0" }),
    ).toThrow("Last-seen location is required.");

    const errors = validateLostForm({
      ...BASE_VALUES,
      name: " ",
      description: "",
      generalArea: "",
      lastSeenAtLocal: "",
      latText: "95",
      lonText: "-190",
      ownershipQuestion: "",
      ownershipAnswer: "",
      consentLostReport: false,
    });

    expect(errors.name).toBeDefined();
    expect(errors.description).toBeDefined();
    expect(errors.generalArea).toBeDefined();
    expect(errors.lastSeenAtLocal).toBeDefined();
    expect(errors.latText).toBeDefined();
    expect(errors.lonText).toBeDefined();
    expect(errors.ownershipQuestion).toBeDefined();
    expect(errors.ownershipAnswer).toBeDefined();
    expect(errors.consentLostReport).toBeDefined();
    expect(localDateTimeToIso("not-a-date")).toBeNull();
  });

  it("produces readable error text when API endpoints return HTTP 500", async () => {
    const res = new Response("Internal Server Error", { status: 500 });
    expect(await readApiError(res, "Could not save lost pet report")).toBe(
      "Could not save lost pet report (HTTP 500).",
    );
  });

  it("follows design token rules and never includes hardcoded colours, gradients, shadows, or emoji", () => {
    const files = ["app/lost/page.tsx", "app/lost/LostReportClient.tsx", "app/lost/helpers.ts"];
    const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

    for (const rel of files) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      expect(content, `${rel} must not hardcode hex colours`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(content, `${rel} must not use gradients`).not.toMatch(/gradient\s*\(/i);
      expect(content, `${rel} must not use shadows`).not.toMatch(/\b(box|text|drop)-shadow\b/i);
      expect(content, `${rel} must not contain emoji`).not.toMatch(emojiRegex);
      expect(content, `${rel} must not say 'matched'`).not.toMatch(/\bmatched\b/i);
    }
  });
});

describe("public fields on the lost form", () => {
  it("explains why contact details are refused in the name and area", () => {
    const errors = validateLostForm({
      name: "Miso 050 123 4567", species: "cat", outdoorAccess: "indoor", description: "Grey cat",
      generalArea: "www.example.invalid", lastSeenAtLocal: "2026-12-01T10:00", latText: "25.1", lonText: "55.2",
      ownershipQuestion: "Which mark?", ownershipAnswer: "Tip", consentLostReport: true, consentModelProcessing: false,
    });
    expect(errors.name).toContain("phone number");
    expect(errors.generalArea).toContain("web address");
  });
});
