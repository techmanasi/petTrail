// B3 share and U6 print the same projection. Build the description from known
// appearance terms so private intake prose never reaches either surface.
import { z } from "zod";
import { id, nonempty, Pet, species } from "./domain";

const sizes = ["small", "medium", "large"];
const colours = ["black", "brown", "grey", "gray", "white", "tan", "orange", "cream", "golden"];
const markings = ["striped", "spotted", "white chest", "white tail tip", "floppy ears"];
const animals = ["cat", "dog", "bird", "pet"];
const appearance = new RegExp(
  `^(?:(?:${sizes.join("|")}) )?(?:(?:${colours.join("|")}) )?(?:${animals.join("|")})(?: — (?:${markings.join("|")}))?$`,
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
});

export function projectPublicPet(pet: Pick<Pet, "id" | "name" | "species" | "generalArea" | "attributes">,
  photoIds: string[], approvedFlyerText: string | null) {
  const { id, name, species, generalArea, attributes } = pet;
  const animal = animals.includes(species) ? species : "pet";
  const size = attributes && sizes.includes(attributes.size) ? attributes.size : null;
  const colour = attributes?.colours.find(value => colours.includes(value));
  const marking = attributes?.markings.find(value => markings.includes(value));
  const appearanceText = [size, colour, animal].filter(Boolean).join(" ");
  return publicPet.parse({ id, name, species, generalArea, photoIds,
    publicDescription: marking ? `${appearanceText} — ${marking}` : appearanceText,
    approvedFlyerText: approvedFlyer.safeParse(approvedFlyerText).success ? approvedFlyerText : null });
}
