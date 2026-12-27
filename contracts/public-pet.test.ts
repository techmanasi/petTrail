import { describe, expect, it } from "vitest";
import { api } from "./http";
import { projectPublicPet } from "./public-pet";

const base = {
  id: "00000000-0000-4000-8000-000000000001", name: "Pip", species: "cat" as const, generalArea: "Paper Park",
};
const attributes = { species: "cat" as const, colours: ["black"], markings: ["white paws"], size: "small" as const };
const describe_ = (description: string, markings = attributes.markings) =>
  projectPublicPet({ ...base, description, attributes: { ...attributes, markings } }, [], null).publicDescription;

describe("public description vocabulary", () => {
  it("keeps the distinguishing details from a description", () => {
    expect(describe_("Black cat, one white sock, torn right ear, blue collar"))
      .toBe("small black cat — one white sock, torn right ear, blue collar");
    expect(describe_("Lost black cat wearing a red harness, green eyes, bushy tail and two white front paws.", []))
      .toBe("small black cat — two white paws, bushy tail, red harness, green eyes");
  });

  it("keeps the same details when they arrive as extracted markings", () => {
    expect(projectPublicPet({ ...base, attributes: { ...attributes, markings: ["torn right ear", "blue collar", "amber eyes", "white feet"] } }, [], null)
      .publicDescription).toBe("small black cat — white paws, torn right ear, blue collar, amber eyes");
  });

  it("does not report details the text rules out", () => {
    expect(describe_("Black cat, no collar, without white socks, lost its blue collar", [])).toBe("small black cat");
  });

  it("never publishes phone numbers, addresses, names or other free text", () => {
    const secrets = [
      "555-0148", "+971 50 000 0000", "27 Paper Lantern Lane", "Unit 4", "finder@example.invalid",
      "Sam Example", "Rowan", "microchip 900000000000001",
    ];
    const text = `Call Sam Example on 555-0148 or +971 50 000 0000, 27 Paper Lantern Lane, Unit 4. ` +
      `finder@example.invalid microchip 900000000000001. Rowan's blue collar says 555-0148, torn right ear near Rowan.`;
    const share = projectPublicPet({ ...base, description: text,
      attributes: { ...attributes, colours: ["black", "Sam Example"], markings: [...secrets, text] } }, [], text);
    expect(share.publicDescription).toBe("small black cat — torn right ear, blue collar");
    for (const secret of secrets) {
      expect(JSON.stringify(share)).not.toContain(secret);
      for (const publicDescription of [secret, `small black cat — ${secret}`, `small black cat — blue collar, ${secret}`]) {
        expect(api.publicPet.response.safeParse({ ...share, publicDescription }).success).toBe(false);
      }
    }
    expect(share.approvedFlyerText).toBeNull();
  });
});
