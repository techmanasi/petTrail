import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { readApiError } from "./apiError";
import { LocationPicker } from "./LocationPicker";
import {
  formatPointInWords,
  mapCentre,
  OPENFREEMAP_LIBERTY_STYLE,
  parseCoordinates,
} from "./locationHelpers";

describe("LocationPicker and helpers", () => {
  it("uses the OpenFreeMap liberty style URL", () => {
    expect(OPENFREEMAP_LIBERTY_STYLE).toBe("https://tiles.openfreemap.org/styles/liberty");
  });

  it("renders Use my location button, map region, empty-state wording, and field error when missing", () => {
    const html = renderToStaticMarkup(
      <LocationPicker
        label="Last-seen location"
        latText=""
        lonText=""
        onCoordsChange={() => {}}
        locationError="Choose a point on the map, use your location, or enter coordinates."
        required
      />,
    );

    expect(html).toContain("Last-seen location (required)");
    expect(html).toContain("Use my location");
    expect(html).toContain("Location map. Tap to drop a pin.");
    expect(html).toContain("No location chosen yet. Tap the map or use your location.");
    expect(html).toContain("Enter coordinates");
    expect(html).toContain('role="alert"');
    expect(html).toContain("Choose a point on the map, use your location, or enter coordinates.");
  });

  it("renders the chosen point in plain words and reveals fallback coordinate fields on coordinate errors", () => {
    const selectedHtml = renderToStaticMarkup(
      <LocationPicker
        latText="12.34000"
        lonText="45.67000"
        onCoordsChange={() => {}}
      />,
    );
    expect(selectedHtml).toContain("Pin placed at 12.3400 degrees north, 45.6700 degrees east.");
    expect(selectedHtml).toContain("Clear location");

    const errorHtml = renderToStaticMarkup(
      <LocationPicker
        latText="95"
        lonText=""
        latError="Latitude must be between -90 and 90."
        lonError="Longitude must be between -180 and 180."
        onCoordsChange={() => {}}
      />,
    );
    expect(errorHtml).toContain("Latitude");
    expect(errorHtml).toContain("Longitude");
    expect(errorHtml).toContain("Latitude must be between -90 and 90.");
    expect(errorHtml).toContain("Longitude must be between -180 and 180.");
  });

  it("rejects empty coordinates and (0, 0), and parses valid coordinates", () => {
    const missing = parseCoordinates("", "");
    expect(missing.point).toBeNull();
    expect(missing.missingError).toBeDefined();

    const nullIsland = parseCoordinates("0", "0");
    expect(nullIsland.point).toBeNull();
    expect(nullIsland.missingError).toContain("(0, 0)");

    const partial = parseCoordinates("12.34", "");
    expect(partial.point).toBeNull();
    expect(partial.lonError).toBeDefined();

    const outOfRange = parseCoordinates("-91", "181");
    expect(outOfRange.point).toBeNull();
    expect(outOfRange.latError).toBeDefined();
    expect(outOfRange.lonError).toBeDefined();

    const valid = parseCoordinates("12.34", "45.67");
    expect(valid.point).toEqual({ lat: 12.34, lon: 45.67 });
    expect(valid.missingError).toBeUndefined();
    expect(valid.latError).toBeUndefined();
    expect(valid.lonError).toBeUndefined();
  });

  it("opens an empty map on the configured city, or the default one", () => {
    expect(mapCentre("12.34, 45.67")).toEqual({ lat: 12.34, lon: 45.67 });
    for (const unusable of [undefined, "", "12.34", "0,0", "95,10", "1,2,3", "north,east", ","]) {
      expect(mapCentre(unusable)).toEqual({ lat: 25.197, lon: 55.274 });
    }
  });

  it("formats coordinates in words for all hemispheres", () => {
    expect(formatPointInWords({ lat: 12.34, lon: 45.67 })).toBe(
      "Pin placed at 12.3400 degrees north, 45.6700 degrees east.",
    );
    expect(formatPointInWords({ lat: -33.8688, lon: -151.2093 })).toBe(
      "Pin placed at 33.8688 degrees south, 151.2093 degrees west.",
    );
  });

  it("reads readable messages from 500 API responses (JSON or HTML/text)", async () => {
    const jsonErrorRes = new Response(
      JSON.stringify({ code: "internal_error", message: "Database temporarily unavailable." }),
      { status: 500, headers: { "Content-Type": "application/json" } },
    );
    expect(await readApiError(jsonErrorRes, "Could not save report")).toBe(
      "Database temporarily unavailable.",
    );

    const html500Res = new Response("<html><body>500 Internal Server Error</body></html>", {
      status: 500,
      headers: { "Content-Type": "text/html" },
    });
    expect(await readApiError(html500Res, "Could not save report")).toBe(
      "Could not save report (HTTP 500).",
    );
  });

  it("follows design token rules without hardcoded colours, gradients, shadows, or emoji", () => {
    const files = [
      "app/_components/LocationPicker.tsx",
      "app/_components/locationHelpers.ts",
      "app/_components/apiError.ts",
    ];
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
