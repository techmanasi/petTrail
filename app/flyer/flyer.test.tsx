import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import jsQR from "jsqr";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { api } from "@/contracts/http";
import { FlyerScreen } from "./FlyerScreen";
import { FlyerSheet, ScissorsMark } from "./FlyerSheet";
import type { PublicPetView } from "./flyer-utils";
import { sightingPath, sightingUrl, speciesWord } from "./flyer-utils";
import { createQrDataUrl } from "./qr";

function decodeQrDataUrl(dataUrl: string): string {
  const encoded = dataUrl.split(",")[1];
  if (!encoded) throw new Error("Expected a PNG data URL");
  const png = PNG.sync.read(Buffer.from(encoded, "base64"));
  const result = jsQR(new Uint8ClampedArray(png.data), png.width, png.height);
  if (!result) throw new Error("QR code did not decode");
  return result.data;
}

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

describe("printable flyer sheet", () => {
  it("renders four cut-out flyers with a real QR in each that decodes to the sighting URL", async () => {
    const expectedUrl = sightingUrl("https://pettrail.test", petId);
    expect(expectedUrl).toBe(`https://pettrail.test${sightingPath(petId)}`);
    const qrSrc = await createQrDataUrl(expectedUrl);

    const html = renderToStaticMarkup(
      <FlyerSheet pet={publicPet} photoSrc={null} qrSrc={qrSrc} qrState="ready" />,
    );

    // No photo: description is shown in large type in place of the photo.
    expect(html.match(/pt-flyer-desc-large/g)).toHaveLength(4);
    expect(html).not.toContain("pt-flyer-desc\"");
    expect(html.match(/small grey cat — white tail tip/g)).toHaveLength(4);
    expect(html.match(/>Lost cat<\/p>/g)).toHaveLength(4);
    expect(html.match(/Paper Park/g)).toHaveLength(4);
    expect(html.match(/aria-label="Flyer \d: Lost cat, Pip"/g)).toHaveLength(4);

    const qrSources = [...html.matchAll(/<img class="pt-flyer-qr-img" src="([^"]+)"/g)].map((match) => match[1]);
    expect(qrSources).toHaveLength(4);
    for (const src of qrSources) {
      expect(decodeQrDataUrl(src)).toBe(expectedUrl);
    }

    // Dashed cut lines and scissors marks, no phone number or exact location.
    expect(html).toContain("pt-cut-vertical");
    expect(html).toContain("pt-cut-horizontal");
    expect(html.match(/class="pt-scissors/g)).toHaveLength(2);
    expect(html.match(/<svg/g)).toHaveLength(2);
    expect(html).not.toContain("12.34");
    expect(html).not.toContain("45.67");
    expect(html).not.toContain("555-");
    expect(html).not.toContain("tel:");
    expect(html).not.toContain("mailto:");
  });

  it("shows a photo and normal description when a photo is present, plus approved text", () => {
    const html = renderToStaticMarkup(
      <FlyerSheet
        pet={{ ...publicPet, approvedFlyerText: "Lost pet. Please report possible sightings." }}
        photoSrc="data:image/png;base64,AA=="
        qrSrc="data:image/png;base64,AA=="
        qrState="ready"
      />,
    );
    expect(html.match(/<img class="pt-photo-slot-img"/g)).toHaveLength(4);
    expect(html).toContain("pt-flyer-desc");
    expect(html).not.toContain("pt-flyer-desc-large");
    expect(html.match(/Lost pet\. Please report possible sightings\./g)).toHaveLength(4);
    expect(speciesWord("unknown")).toBe("pet");
    expect(speciesWord("bird")).toBe("bird");
  });

  it("renders QR loading and error states and the scissors mark without emoji", () => {
    const loading = renderToStaticMarkup(
      <FlyerSheet pet={publicPet} photoSrc={null} qrSrc={null} qrState="loading" />,
    );
    expect(loading.match(/Preparing QR code/g)).toHaveLength(4);

    const error = renderToStaticMarkup(
      <FlyerSheet pet={publicPet} photoSrc={null} qrSrc={null} qrState="error" />,
    );
    expect(error.match(/QR code unavailable\./g)).toHaveLength(4);
    expect(error).toContain('role="alert"');

    const mark = renderToStaticMarkup(<ScissorsMark />);
    expect(mark).toContain("<svg");
    expect(mark).toContain('aria-hidden="true"');
  });

  it("renders the flyer screen loading state before the API responds", () => {
    const html = renderToStaticMarkup(<FlyerScreen petId={petId} />);
    expect(html).toContain("Loading flyer");
    expect(html).toContain("Printable flyer");
    expect(html).toContain("pt-flyer-screen");
  });

  it("includes A4 one-page print CSS with dashed cut lines", () => {
    const css = fs.readFileSync(path.join(process.cwd(), "app/flyer/flyer.css"), "utf8");
    expect(css).toContain("@page");
    expect(css).toContain("size: A4 portrait");
    expect(css).toContain("@media print");
    expect(css).toContain("width: 210mm");
    expect(css).toContain("height: 297mm");
    expect(css).toContain("border-left: 1px dashed var(--ink)");
    expect(css).toContain("border-top: 1px dashed var(--ink)");
    expect(css).toContain(".pt-scissors-top");
    expect(css).toContain(".pt-scissors-left");
    expect(css).toContain("print-color-adjust: exact");
  });

  it("keeps task screens on design tokens only", () => {
    const files = [
      "app/log/AgentLog.tsx",
      "app/log/AgentLogView.tsx",
      "app/log/QrPreview.tsx",
      "app/log/qr.ts",
      "app/log/log-utils.ts",
      "app/log/log.css",
      "app/share/SharePet.tsx",
      "app/share/ShareView.tsx",
      "app/share/share-utils.ts",
      "app/share/share.css",
      "app/flyer/FlyerScreen.tsx",
      "app/flyer/FlyerSheet.tsx",
      "app/flyer/qr.ts",
      "app/flyer/flyer-utils.ts",
      "app/flyer/flyer.css",
    ];
    const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
    for (const rel of files) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), "utf8");
      expect(content, `${rel} must not hardcode hex colours`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(content, `${rel} must not use rgb/hsl colours`).not.toMatch(/\b(rgb|hsl)a?\(/i);
      expect(content, `${rel} must not use gradients`).not.toMatch(/gradient\s*\(/i);
      expect(content, `${rel} must not use shadows`).not.toMatch(/\b(box|text|drop)-shadow\b/i);
      expect(content, `${rel} must not contain emoji`).not.toMatch(emojiRegex);
      expect(content, `${rel} must not use rounded corners`).not.toMatch(/border-radius\s*:\s*(?!0[;\s])/);
      for (const match of content.matchAll(/font-family\s*:\s*([^;]+);/g)) {
        expect(match[1].trim(), `${rel} font-family must use a token`).toMatch(/^var\(--type-(display|body|data)\)$/);
      }
    }
  });
});
