import { describe, expect, it } from "vitest";
import { projectPublicPet } from "@/contracts/public-pet";
import { composeDescription, EMPTY_APPEARANCE, OTHER, toggleChoice } from "./appearance";

const appearance = {
  colour: { picked: ["Ginger", "White"], other: "" },
  size: { picked: ["Medium"], other: "" },
  markings: { picked: ["White chest", "White paws"], other: "" },
  collar: { picked: ["Red collar"], other: "" },
};

describe("appearance choices", () => {
  it("writes the choices and the owner's words as one description", () => {
    expect(composeDescription(appearance, " Shy. ")).toBe("Medium ginger and white. White chest, white paws. Red collar. Shy.");
    expect(composeDescription(EMPTY_APPEARANCE, "")).toBe("");
  });

  it("uses the typed words for Other", () => {
    expect(composeDescription({
      ...EMPTY_APPEARANCE,
      colour: { picked: [OTHER], other: "smoky blue" },
      collar: { picked: [OTHER], other: "purple with a bell" },
    }, "")).toBe("Smoky blue. Collar: purple with a bell.");
  });

  it("replaces a single choice and adds to a multiple one", () => {
    expect(toggleChoice({ picked: ["Small"], other: "" }, "Large", false).picked).toEqual(["Large"]);
    expect(toggleChoice({ picked: ["Black"], other: "" }, "White", true).picked).toEqual(["Black", "White"]);
    expect(toggleChoice({ picked: [OTHER], other: "x" }, OTHER, true)).toEqual({ picked: [], other: "" });
  });

  it("puts the chosen markings and collar on the flyer", () => {
    const shared = projectPublicPet({
      id: "00000000-0000-4000-8000-000000000001", name: "Pip", species: "cat", generalArea: "Paper Park",
      attributes: null, description: composeDescription(appearance, ""),
    }, [], null);
    expect(shared.publicDescription).toBe("cat — white chest, white paws, red collar");
  });
});
