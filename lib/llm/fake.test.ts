import { describe, expect, it } from "vitest";
import { createFakeModel, MAX_FAKE_ARRAY_ITEMS } from "./fake";

type CallOptions = Parameters<ReturnType<typeof createFakeModel>["doGenerate"]>[0];

function userPrompt(text: string): CallOptions["prompt"] {
  return [{ role: "user", content: [{ type: "text", text }] }];
}

async function generateWithSchema(schema: Record<string, unknown>, text: string): Promise<unknown> {
  const model = createFakeModel("extraction");
  const result = await model.doGenerate({
    prompt: userPrompt(text),
    responseFormat: { type: "json", schema },
  } as CallOptions);
  const part = result.content.find(item => item.type === "text");
  if (!part || part.type !== "text") throw new Error("fake model returned no text");
  return JSON.parse(part.text);
}

const attributesSchema = {
  type: "object",
  properties: {
    species: { type: "string" },
    colours: { type: "array", items: { type: "string" } },
    markings: { type: "array", items: { type: "string" } },
    size: { type: "string" },
  },
};

describe("createFakeModel", () => {
  it("returns deterministic role text for plain prompts even when they mention extraction keywords", async () => {
    for (const role of ["agent", "extraction"] as const) {
      const model = createFakeModel(role);
      const result = await model.doGenerate({
        prompt: userPrompt("Please extract species, colours and markings from this post."),
      } as CallOptions);
      const part = result.content.find(item => item.type === "text");
      if (!part || part.type !== "text") throw new Error("fake model returned no text");
      expect(part.text).toBe(`Deterministic fake response for ${role}.`);
      expect(part.text).not.toContain("species");
    }
  });

  it("fills attribute schemas from the prompt without relying on keywords elsewhere", async () => {
    const result = await generateWithSchema(attributesSchema, "Small grey cat with a white chest.");
    expect(result).toEqual({ species: "cat", colours: ["grey"], markings: ["white chest"], size: "small" });
  });

  it("honours minItems up to the fake output bound", async () => {
    const schema = {
      type: "object",
      properties: {
        items: { type: "array", minItems: 5, items: { type: "string" } },
        capped: { type: "array", minItems: MAX_FAKE_ARRAY_ITEMS + 20, items: { type: "string" } },
      },
    };
    const result = await generateWithSchema(schema, "lost pet") as { items: string[]; capped: string[] };
    expect(result.items).toEqual(["fake", "fake", "fake", "fake", "fake"]);
    expect(result.capped).toHaveLength(MAX_FAKE_ARRAY_ITEMS);
  });
});
