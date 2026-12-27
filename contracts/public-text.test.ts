import { describe, expect, it } from "vitest";
import pets from "../fixtures/pets.json";
import { api } from "./http";
import { publicTextProblem } from "./public-text";

describe("text that is printed publicly", () => {
  it.each(["Miso", "Biscuit mf3k9z2a", "R2-D2", "Paper Park", "Block 7, Sector 12", "St. John's Wood", "Al Barsha 1"])(
    "accepts %s", value => expect(publicTextProblem(value, "Pet name", 40)).toBeNull());

  it.each([
    ["Miso 050 123 4567", "phone number"], ["Call +971-50-123-4567", "phone number"], ["(050) 123.4567", "phone number"],
    ["\uFF10\uFF15\uFF10\uFF11\uFF12\uFF13\uFF14", "phone number"], ["me@example.invalid", "email address"],
    ["see https://example.invalid", "web address"], ["www.example", "web address"], ["findmiso.com", "web address"],
    ["x".repeat(41), "40 characters or fewer"],
  ])("refuses %s", (value, reason) => expect(publicTextProblem(value, "Pet name", 40)).toContain(reason));

  it("applies to the name and general area of a lost report", () => {
    const { name, species, outdoorAccess, description, generalArea, lastSeen, lastSeenAt } = pets[0];
    const body = { name, species, outdoorAccess, description, generalArea, lastSeen, lastSeenAt, ownershipQuestion: "Which mark?",
      ownershipAnswer: "Tip", consents: [{ purpose: "lost_report", noticeVersion: "1", recipients: [], countries: [], method: "checkbox" }] };
    const parse = (changes: object) => api.createPet.request.safeParse({ params: {}, query: {}, body: { ...body, ...changes } });
    expect(parse({}).success).toBe(true);
    expect(parse({ name: "Miso 0501234567" }).error?.issues[0].message).toContain("Pet name is shown publicly");
    expect(parse({ generalArea: "a@example.invalid" }).error?.issues[0].message).toContain("General area is shown publicly");
    expect(parse({ generalArea: "x".repeat(81) }).success).toBe(false);
  });
});
