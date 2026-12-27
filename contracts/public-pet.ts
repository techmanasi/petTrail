// B3 share and U6 print the same projection. Build the description from known
// appearance terms so private intake prose never reaches either surface: text is
// only ever searched for these terms, and only the terms themselves are printed.
import { z } from "zod";
import { id, nonempty, Pet, point, species } from "./domain";

const sizes = ["small", "medium", "large"];
const colours = [
  "black", "brown", "grey", "gray", "white", "tan", "orange", "cream", "golden", "ginger", "silver",
  "fawn", "beige", "tortoiseshell", "calico", "red", "yellow", "blue",
];
const animals = ["cat", "dog", "bird", "pet"];

const tones = ["black", "brown", "grey", "gray", "white", "tan", "orange", "cream", "golden", "ginger"];
const collarColours = [...tones, "red", "blue", "green", "yellow", "pink", "purple"];
const eyeColours = ["green", "blue", "amber", "yellow", "brown", "copper", "orange", "odd"];
const sides = ["left", "right"];
const paws = ["paw", "sock", "foot"];
const pawCounts = ["one", "two", "three", "four"];
const earStates = ["torn", "notched", "clipped", "tipped", "floppy", "folded", "pointed"];
const tailStates = ["bushy", "fluffy", "short", "long", "bent", "kinked", "curly", "docked", "striped"];
const plural: Record<string, string> = { paw: "paws", sock: "socks", foot: "feet" };
const fixed = [
  "striped", "spotted", "tuxedo", "patches", "white chest", "white muzzle", "white tail tip", "black tail tip",
  "no tail", "white paws", "white socks",
];

const word = (list: string[]) => `(?:${list.join("|")})`;
// Every phrase that may appear after the animal. Nothing else can be published.
const feature = [
  word(fixed),
  `(?:one )?white (?:front |back )?(?:${sides.join("|")} )?${word(paws)}`,
  `${word(pawCounts.slice(1))} white ${word(Object.values(plural))}`,
  `${word(earStates)} (?:${sides.join("|")} )?ear`,
  `${word(earStates)} ears`,
  `${word(tailStates)} tail`,
  `(?:${word(collarColours)} )?(?:collar|harness)`,
  `${word(eyeColours)} eyes`,
].join("|");
const appearance = new RegExp(
  `^(?:${word(sizes)} )?(?:${word(colours)}(?: and ${word(colours)})? )?${word(animals)}(?: — (?:${feature})(?:, (?:${feature}))*)?$`,
);
const publicDescription = z.string().regex(appearance);
// Only owner-approved copy is stored here. Limit publishable drafts to safe
// sentences, optionally including the same controlled appearance description.
const approvedFlyer = z.string().refine(text => {
  const sentences = text.split(". ");
  return sentences.every(sentence => {
    const body = sentence.replace(/\.$/, "");
    return ["Lost pet", "Please report possible sightings", "Scan the QR code to report a sighting"].includes(body)
      || appearance.test(body);
  });
});
export const publicPet = z.strictObject({
  id, name: nonempty, species, publicDescription, generalArea: nonempty,
  photoIds: z.array(id), approvedFlyerText: approvedFlyer.nullable(),
  // Present only when the owner chose to show it.
  exactLocation: point.optional(),
});

// Printing order.
const slots = ["coat", "chest", "muzzle", "paws", "ears", "tail", "collar", "eyes"] as const;
type Slot = (typeof slots)[number];
// One rule per body part. Each builds its phrase from the captured list words only.
const rules: Array<[Slot, RegExp, (match: string[]) => string]> = [
  ["coat", /\b(striped|stripes|tabby)\b(?! tail)/, () => "striped"],
  ["coat", /\b(spotted|spots|speckled)\b/, () => "spotted"],
  ["coat", /\btuxedo\b/, () => "tuxedo"],
  ["coat", /\b(patches|patched|patchy)\b/, () => "patches"],
  ["chest", /\bwhite (chest|bib|breast)\b/, () => "white chest"],
  ["muzzle", /\bwhite (muzzle|nose|face|blaze)\b/, () => "white muzzle"],
  ["paws", new RegExp(`\\b(?:(${word([...pawCounts, "a"])}) )?white (?:(front|back) )?(?:(left|right) )?(paws?|socks?|foot|feet)\\b`), m => {
    const [, count, end, side, part] = m;
    const single = paws.includes(part);
    const number = count === "a" ? "one" : count;
    const lead = single ? "one " : number && number !== "one" ? `${number} ` : "";
    return `${lead}white ${single ? [end, side, part].filter(Boolean).join(" ") : plural[part.replace(/s$/, "")] ?? "paws"}`;
  }],
  ["ears", new RegExp(`\\b(${word(earStates)}) (?:(left|right) )?(ears?)\\b`), m => m[3] === "ear" ? [m[1], m[2], "ear"].filter(Boolean).join(" ") : `${m[1]} ears`],
  ["ears", new RegExp(`\\b(left|right) ear (?:is )?(${word(earStates)})\\b`), m => `${m[2]} ${m[1]} ear`],
  ["tail", /\b(white|black) (?:tail tip|tip (?:of|on) (?:the |its |his |her )?tail)\b/, m => `${m[1]} tail tip`],
  ["tail", new RegExp(`\\b(${word(tailStates)}) tail\\b`), m => `${m[1]} tail`],
  ["tail", /\bno tail\b/, () => "no tail"],
  ["collar", new RegExp(`\\b(?:(${word(collarColours)}) )?(collar|harness)\\b`), m => [m[1], m[2]].filter(Boolean).join(" ")],
  ["eyes", new RegExp(`\\b(${word(eyeColours)}) eyes\\b`), m => `${m[1]} eyes`],
];

function findFeatures(text: string, found: Map<Slot, string>) {
  // Clauses keep "no collar" or "lost its collar" from reading as a collar.
  for (const clause of text.toLowerCase().split(/[,.;!?\n]|\bbut\b/)) {
    for (const [slot, pattern, phrase] of rules) {
      const match = pattern.exec(clause);
      if (!match || found.has(slot)) continue;
      if (/\b(no|not|without|(lost|missing) (its|his|her|their))( (a|any|the))? *$/.test(clause.slice(0, match.index))) continue;
      found.set(slot, phrase([...match]));
    }
  }
}

// `description` is optional: when supplied, it adds details extraction left out.
export function projectPublicPet(pet: Pick<Pet, "id" | "name" | "species" | "generalArea" | "attributes"> & { description?: string; exactLocation?: { lat: number; lon: number } },
  photoIds: string[], approvedFlyerText: string | null) {
  const { id, name, species, generalArea, attributes, description } = pet;
  const animal = animals.includes(species) ? species : "pet";
  const size = attributes && sizes.includes(attributes.size) ? attributes.size : null;
  const colour = [...new Set(attributes?.colours.filter(value => colours.includes(value)))].slice(0, 2).join(" and ");
  const found = new Map<Slot, string>();
  // The owner's wording is the more specific, so it is read before the attributes.
  if (description) findFeatures(description, found);
  for (const marking of attributes?.markings ?? []) findFeatures(marking, found);
  const appearanceText = [size, colour, animal].filter(Boolean).join(" ");
  return publicPet.parse({ id, name, species, generalArea, photoIds, ...(pet.exactLocation ? { exactLocation: pet.exactLocation } : {}),
    publicDescription: found.size ? `${appearanceText} — ${slots.flatMap(slot => found.get(slot) ?? []).join(", ")}` : appearanceText,
    approvedFlyerText: approvedFlyer.safeParse(approvedFlyerText).success ? approvedFlyerText : null });
}
