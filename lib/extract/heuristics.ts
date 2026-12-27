import { ExtractedAttributes } from "@/contracts/domain";

const SPECIES_WORDS: Record<string, ExtractedAttributes["species"]> = {
  cat: "cat", cats: "cat", kitten: "cat", kittens: "cat", kitty: "cat", feline: "cat", tabby: "cat", tomcat: "cat",
  dog: "dog", dogs: "dog", puppy: "dog", puppies: "dog", pup: "dog", canine: "dog", hound: "dog",
  terrier: "dog", retriever: "dog", shepherd: "dog",
  bird: "bird", birds: "bird", parrot: "bird", budgie: "bird", budgerigar: "bird", cockatiel: "bird",
  canary: "bird", pigeon: "bird", dove: "bird", sparrow: "bird", crow: "bird", eagle: "bird", owl: "bird",
  finch: "bird", lovebird: "bird",
  rabbit: "other", bunny: "other", hamster: "other", guinea: "other", ferret: "other", turtle: "other",
  tortoise: "other", snake: "other", lizard: "other", gecko: "other", fish: "other",
};
const SPECIES_PATTERN = new RegExp(`\\b(?:${Object.keys(SPECIES_WORDS).join("|")})\\b`, "gi");

const MARKINGS: Array<{ name: string; pattern: RegExp }> = [
  { name: "white tail tip", pattern: /\bwhite\s+(?:(?:tip\s+(?:of|on)?\s*)?(?:the\s+|its\s+)?tail\s+tip|tail\s+tip|tip\s+(?:of|on)\s+(?:the\s+|its\s+)?tail)\b/i },
  { name: "white chest", pattern: /\bwhite\s+(?:chest|bib|breast)\b/i },
  { name: "white paws", pattern: /\bwhite\s+(?:paws?|socks?|feet|toes)\b/i },
  { name: "white muzzle", pattern: /\bwhite\s+(?:muzzle|nose|face|blaze)\b/i },
  { name: "floppy ears", pattern: /\bfloppy\s+ears?\b/i },
  { name: "striped", pattern: /\b(?:striped|stripes|tabby)\b/i },
  { name: "spotted", pattern: /\b(?:spotted|spots|speckled)\b/i },
  { name: "tuxedo", pattern: /\btuxedo\b/i },
  { name: "patches", pattern: /\b(?:patches|patched|patchy)\b/i },
];

const COLOURS = [
  "tortoiseshell", "golden", "silver", "ginger", "black", "brown", "grey", "gray", "white", "tan",
  "orange", "cream", "fawn", "beige", "calico", "gold", "red", "yellow", "blue", "pink",
];
const COLOUR_PATTERN = new RegExp(`\\b(?:${COLOURS.join("|")})\\b`, "gi");

const SIZE_WORDS: Record<string, ExtractedAttributes["size"]> = {
  small: "small", smaller: "small", tiny: "small", little: "small", young: "small", baby: "small",
  medium: "medium", midsize: "medium", "mid-size": "medium", "medium-sized": "medium",
  large: "large", larger: "large", big: "large", huge: "large", giant: "large", tall: "large",
};
const SIZE_PATTERN = new RegExp(`\\b(?:${Object.keys(SIZE_WORDS).join("|")})\\b`, "gi");

function detectSpecies(text: string): ExtractedAttributes["species"] {
  SPECIES_PATTERN.lastIndex = 0;
  const match = SPECIES_PATTERN.exec(text);
  return match ? SPECIES_WORDS[match[0].toLowerCase()] ?? "unknown" : "unknown";
}

function detectMarkings(text: string): { markings: string[]; colourText: string } {
  let colourText = text.replace(/\b[a-z]+\s+(?:collar|harness|leash|bandana)\b/gi, " ");
  const found: Array<{ index: number; name: string; length: number }> = [];
  for (const { name, pattern } of MARKINGS) {
    const match = pattern.exec(colourText);
    if (!match) continue;
    found.push({ index: match.index, name, length: match[0].length });
    colourText = colourText.slice(0, match.index) + " ".repeat(match[0].length) + colourText.slice(match.index + match[0].length);
    pattern.lastIndex = 0;
  }
  found.sort((a, b) => a.index - b.index);
  const markings: string[] = [];
  for (const item of found) if (!markings.includes(item.name)) markings.push(item.name);
  return { markings, colourText };
}

function detectColours(text: string): string[] {
  const colours: string[] = [];
  COLOUR_PATTERN.lastIndex = 0;
  for (const match of text.matchAll(COLOUR_PATTERN)) {
    const colour = match[0].toLowerCase();
    if (!colours.includes(colour)) colours.push(colour);
  }
  return colours;
}

function detectSize(text: string, species: ExtractedAttributes["species"]): ExtractedAttributes["size"] {
  SIZE_PATTERN.lastIndex = 0;
  const match = SIZE_PATTERN.exec(text);
  if (match) return SIZE_WORDS[match[0].toLowerCase()] ?? "unknown";
  return species === "cat" || species === "bird" ? "small" : species === "dog" ? "medium" : "unknown";
}

const EMPTY_ATTRIBUTES: ExtractedAttributes = { species: "unknown", colours: [], markings: [], size: "unknown" };

// Deterministic local extraction used by the offline fake model and the API-failure fallback.
export function heuristicAttributes(text: string | undefined): ExtractedAttributes {
  if (!text || !text.trim()) return ExtractedAttributes.parse(EMPTY_ATTRIBUTES);
  const species = detectSpecies(text);
  const { markings, colourText } = detectMarkings(text);
  const colours = detectColours(colourText);
  const size = detectSize(text, species);
  return ExtractedAttributes.parse({ species, colours, markings, size });
}
