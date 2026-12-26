import fs from "node:fs";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import GalleryPage from "@/app/gallery/page";
import {
  AgentStep,
  ChoiceChip,
  DiaryEntry,
  FlyerHeader,
  MapPin,
  MessageBubble,
  PhotoSlot,
  PrimaryButton,
  Screen,
  SearchRing,
  SecondaryButton,
  TextField,
  Trail,
} from "@/ui";

const DESIGN_TOKENS: Record<string, string> = {
  "--ink": "#14161a",
  "--paper": "#f1f2ee",
  "--flyer": "#ffe23d",
  "--trail": "#1f46c7",
  "--muted": "#50545c",
  "--rule": "#c9ccc4",
  "--slot": "#dfe1da",
  "--field": "#ffffff",
  "--map-ground": "#e4e6df",
  "--map-park": "#cbd6c4",
};

describe("design tokens and CSS rules", () => {
  const rootDir = process.cwd();
  const tokensCss = fs.readFileSync(path.join(rootDir, "ui/tokens.css"), "utf8");
  const componentsCss = fs.readFileSync(path.join(rootDir, "ui/components.css"), "utf8");

  it("defines every token from docs/design.md with exact hex values", () => {
    for (const [token, value] of Object.entries(DESIGN_TOKENS)) {
      expect(tokensCss).toContain(`${token}: ${value};`);
    }
  });

  it("forbids gradients, shadows, off-token hex colours and emoji in ui/ and app/gallery", () => {
    const filesToCheck = [
      "ui/components.css",
      "ui/Screen.tsx",
      "ui/PrimaryButton.tsx",
      "ui/SecondaryButton.tsx",
      "ui/ChoiceChip.tsx",
      "ui/TextField.tsx",
      "ui/FlyerHeader.tsx",
      "ui/PhotoSlot.tsx",
      "ui/MapPin.tsx",
      "ui/SearchRing.tsx",
      "ui/Trail.tsx",
      "ui/DiaryEntry.tsx",
      "ui/AgentStep.tsx",
      "ui/MessageBubble.tsx",
      "app/gallery/page.tsx",
    ];

    const emojiRegex = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;

    for (const rel of filesToCheck) {
      const content = fs.readFileSync(path.join(rootDir, rel), "utf8");
      expect(content, `${rel} must not hardcode hex colours`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(content, `${rel} must not use gradients`).not.toMatch(/gradient\s*\(/i);
      expect(content, `${rel} must not use shadows`).not.toMatch(/\b(box|text|drop)-shadow\b/i);
      expect(content, `${rel} must not contain emoji`).not.toMatch(emojiRegex);
    }

    // Only map pins and search rings may use non-zero border-radius
    const radiusMatches = [...componentsCss.matchAll(/border-radius\s*:\s*([^;]+);/g)].map(
      (m) => m[1].trim(),
    );
    expect(radiusMatches.every((val) => val === "0" || val === "50%")).toBe(true);
  });

  it("pins Screen action to its own bottom row, enforces 44px chip width, and wraps long message bodies", () => {
    expect(componentsCss).toMatch(/\.pt-screen\s*\{[^}]*height:\s*100dvh;/);
    expect(componentsCss).toMatch(/\.pt-screen-body\s*\{[^}]*overflow-y:\s*auto;/);
    expect(componentsCss).not.toMatch(/\.pt-screen-action\s*\{[^}]*margin-top:\s*auto;/);
    expect(componentsCss).toMatch(/\.pt-chip\s*\{[^}]*min-width:\s*var\(--touch-min\);/);
    expect(componentsCss).toMatch(/\.pt-chip\s*\{[^}]*min-height:\s*var\(--touch-min\);/);
    expect(componentsCss).toMatch(/\.pt-message-body\s*\{[^}]*overflow-wrap:\s*anywhere;/);
  });
});

describe("shared UI components", () => {
  it("renders PrimaryButton and SecondaryButton as real buttons", () => {
    const primary = renderToStaticMarkup(
      <PrimaryButton fullWidth type="submit">
        Report lost pet
      </PrimaryButton>,
    );
    expect(primary).toContain("<button");
    expect(primary).toContain('type="submit"');
    expect(primary).toContain("pt-btn-primary");
    expect(primary).toContain("pt-btn-full");

    const secondary = renderToStaticMarkup(<SecondaryButton>Not my cat</SecondaryButton>);
    expect(secondary).toContain("<button");
    expect(secondary).toContain('type="button"');
    expect(secondary).toContain("pt-btn-secondary");
  });

  it("renders ChoiceChip with aria-pressed state", () => {
    const selected = renderToStaticMarkup(<ChoiceChip label="Cat" selected />);
    const unselected = renderToStaticMarkup(<ChoiceChip label="Dog" />);
    expect(selected).toContain('aria-pressed="true"');
    expect(unselected).toContain('aria-pressed="false"');
  });

  it("renders TextField with matched label, hint, error, and native input/textarea props", () => {
    const inputHtml = renderToStaticMarkup(
      <TextField
        id="pet-name"
        label="Pet name"
        hint="Test data only"
        error="Name is required"
        type="date"
        min="2026-01-01"
        max="2026-12-31"
        autoComplete="off"
        inputMode="numeric"
      />,
    );
    expect(inputHtml).toContain('<label class="pt-field-label" for="pet-name">Pet name</label>');
    expect(inputHtml).toContain('id="pet-name"');
    expect(inputHtml).toContain('type="date"');
    expect(inputHtml).toContain('min="2026-01-01"');
    expect(inputHtml).toContain('max="2026-12-31"');
    expect(inputHtml).toMatch(/autoComplete="off"/i);
    expect(inputHtml).toMatch(/inputMode="numeric"/i);
    expect(inputHtml).toContain('aria-describedby="pet-name-hint pet-name-error"');
    expect(inputHtml).toContain('aria-invalid="true"');
    expect(inputHtml).toContain('role="alert"');

    const areaHtml = renderToStaticMarkup(
      <TextField
        id="notes"
        label="Notes"
        hint="Include markings"
        error="Describe what you saw"
        multiline
        rows={4}
        autoComplete="off"
        inputMode="text"
      />,
    );
    expect(areaHtml).toContain("<textarea");
    expect(areaHtml).toContain('rows="4"');
    expect(areaHtml).toMatch(/autoComplete="off"/i);
    expect(areaHtml).toMatch(/inputMode="text"/i);
    expect(areaHtml).toContain('aria-describedby="notes-hint notes-error"');
    expect(areaHtml).toContain('aria-invalid="true"');
    expect(areaHtml).toContain('role="alert"');
  });

  it("renders FlyerHeader tones and sizes", () => {
    const masthead = renderToStaticMarkup(
      <FlyerHeader title="Lost" size="masthead" status="Lost cat · Paper Park" />,
    );
    expect(masthead).toContain("pt-flyer-header-flyer");
    expect(masthead).toContain("pt-flyer-title-masthead");
    expect(masthead).toContain("Lost cat · Paper Park");

    const ink = renderToStaticMarkup(
      <FlyerHeader title="Check match" tone="ink" as="h2" />,
    );
    expect(ink).toContain("pt-flyer-header-ink");
    expect(ink).toContain("<h2");
  });

  it("renders PhotoSlot empty, clickable, upload, and populated states without nested controls", () => {
    const empty = renderToStaticMarkup(<PhotoSlot label="Face" caption="Optional" />);
    expect(empty).toContain("<figure");
    expect(empty).toContain("Face");
    expect(empty).toContain("Optional");

    const button = renderToStaticMarkup(<PhotoSlot label="Side" onClick={() => {}} />);
    expect(button).toContain("<button");
    expect(button).toContain('aria-label="Side"');
    expect(button).not.toContain("<input");

    const upload = renderToStaticMarkup(
      <PhotoSlot id="face-upload" label="Face" caption="Optional" name="face" upload />,
    );
    expect(upload).toContain('<label class="pt-photo-slot pt-photo-slot-square" for="face-upload">');
    expect(upload).toContain('id="face-upload"');
    expect(upload).toContain('type="file"');
    expect(upload).toContain('name="face"');
    expect(upload).toContain('accept="image/*"');
    expect(upload).not.toContain("<button");

    const populated = renderToStaticMarkup(
      <PhotoSlot label="Owner photo" src="data:image/png;base64,AA==" alt="Grey cat" />,
    );
    expect(populated).toContain("<img");
    expect(populated).toContain('alt="Grey cat"');
  });

  it("renders MapPin, SearchRing, and Trail with status words by default and number + status together", () => {
    const confirmedPin = renderToStaticMarkup(<MapPin number={1} status="confirmed" />);
    expect(confirmedPin).toContain("pt-map-pin-confirmed");
    expect(confirmedPin).toContain('<span class="sr-only">Sighting 1, Confirmed sighting</span>');
    expect(confirmedPin).toContain('<span class="pt-map-pin-status" aria-hidden="true">Confirmed sighting</span>');

    const hiddenStatusPin = renderToStaticMarkup(
      <MapPin number={3} status="pending" showStatus={false} />,
    );
    expect(hiddenStatusPin).toContain('<span class="sr-only">Sighting 3, Waiting for owner</span>');
    expect(hiddenStatusPin).not.toContain("pt-map-pin-status");

    const pendingPin = renderToStaticMarkup(
      <MapPin number={2} status="pending" onClick={() => {}} />,
    );
    expect(pendingPin).toContain("<button");
    expect(pendingPin).toContain('aria-label="Sighting 2, Waiting for owner"');
    expect(pendingPin).toContain("pt-map-pin-pending");
    expect(pendingPin).toContain('<span class="pt-map-pin-status" aria-hidden="true">Waiting for owner</span>');

    const ring = renderToStaticMarkup(<SearchRing radiusMetres={400} />);
    expect(ring).toContain("400 m");

    const solidTrail = renderToStaticMarkup(<Trail confirmed />);
    expect(solidTrail).not.toContain("stroke-dasharray");
    const dashedTrail = renderToStaticMarkup(<Trail confirmed={false} />);
    expect(dashedTrail).toContain('stroke-dasharray="6 4"');
  });

  it("renders DiaryEntry, AgentStep, and MessageBubble", () => {
    const diary = renderToStaticMarkup(
      <DiaryEntry
        time="09:14"
        number={2}
        description="Grey cat near north bench."
        status="possible"
        area="Paper Park"
      />,
    );
    expect(diary).toContain("<time");
    expect(diary).toContain("#2");
    expect(diary).toContain("Possible match, not certain");

    const step = renderToStaticMarkup(
      <AgentStep time="09:15" tool="match" summary="Queued one possible match." />,
    );
    expect(step).toContain("pt-agent-tool");
    expect(step).toContain("match");

    const own = renderToStaticMarkup(<MessageBubble sender="own" body="Yellow bubble" />);
    const other = renderToStaticMarkup(<MessageBubble sender="other" body="White bubble" />);
    expect(own).toContain("pt-message-own");
    expect(other).toContain("pt-message-other");
  });

  it("renders Screen layout with header, main, bottom action, and optional form", () => {
    const html = renderToStaticMarkup(
      <Screen
        header={<FlyerHeader title="PetTrail" />}
        action={<PrimaryButton fullWidth>Continue</PrimaryButton>}
        onSubmit={() => {}}
      >
        <p>Body content</p>
      </Screen>,
    );
    expect(html).toContain("pt-screen");
    expect(html).toContain("<header");
    expect(html).toContain("<main");
    expect(html).toContain("<form");
    expect(html).toContain("pt-screen-action");
  });

  it("renders the component gallery page with distinct comparison photos", () => {
    const html = renderToStaticMarkup(<GalleryPage />);
    expect(html).toContain("U0 Component Gallery");
    expect(html).toContain("--flyer");
    expect(html).toContain("Possible match, not certain");
    expect(html).toContain("Save and continue");

    const imgMatches = [...html.matchAll(/<img[^>]*src="([^"]+)"[^>]*alt="([^"]+)"/g)];
    expect(imgMatches).toHaveLength(2);
    expect(imgMatches[0][1]).not.toBe(imgMatches[1][1]);
    expect(imgMatches[0][2]).not.toBe(imgMatches[1][2]);
  });
});
