// The appearance buttons on the lost form. Their words are the ones the flyer can print
// (contracts/public-pet.ts); anything typed under "Other" is used for matching only.
export const OTHER = "Other";

export const APPEARANCE_GROUPS = [
  { key: "colour", label: "Colour", multiple: true,
    options: ["Black", "White", "Grey", "Brown", "Ginger", "Cream", "Golden", "Tan"] },
  { key: "size", label: "Size", multiple: false, options: ["Small", "Medium", "Large"] },
  { key: "markings", label: "Markings", multiple: true,
    options: ["Striped", "Spotted", "Patches", "Tuxedo", "White chest", "White paws", "White muzzle", "White tail tip"] },
  { key: "collar", label: "Collar", multiple: false,
    options: ["No collar", "Red collar", "Blue collar", "Green collar", "Black collar", "Pink collar"] },
] as const;

export type AppearanceKey = (typeof APPEARANCE_GROUPS)[number]["key"];
export type AppearanceChoice = { picked: string[]; other: string };
export type Appearance = Record<AppearanceKey, AppearanceChoice>;

export const EMPTY_APPEARANCE: Appearance = {
  colour: { picked: [], other: "" }, size: { picked: [], other: "" },
  markings: { picked: [], other: "" }, collar: { picked: [], other: "" },
};

export function toggleChoice(choice: AppearanceChoice, option: string, multiple: boolean): AppearanceChoice {
  const on = choice.picked.includes(option);
  const picked = on ? choice.picked.filter(value => value !== option) : multiple ? [...choice.picked, option] : [option];
  return { picked, other: picked.includes(OTHER) ? choice.other : "" };
}

function words({ picked, other }: AppearanceChoice) {
  return picked.flatMap(value => value === OTHER ? (other.trim() ? [other.trim()] : []) : [value.toLowerCase()]);
}

function sentence(text: string) {
  return text ? `${text[0].toUpperCase()}${text.slice(1).replace(/[.\s]+$/, "")}.` : "";
}

/** The saved description: the choices as sentences, then the owner's own words. */
export function composeDescription(appearance: Appearance, description: string) {
  const collar = words(appearance.collar).join(" ");
  const typedCollar = appearance.collar.picked.includes(OTHER) && collar;
  return [
    sentence([words(appearance.size).join(" "), words(appearance.colour).join(" and ")].filter(Boolean).join(" ")),
    sentence(words(appearance.markings).join(", ")),
    sentence(typedCollar ? `collar: ${collar}` : collar),
    description.trim(),
  ].filter(Boolean).join(" ");
}
