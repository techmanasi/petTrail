import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  runAgent: vi.fn(async () => ({ runId: "00000000-0000-4000-8000-000000000061", steps: [], drafts: null })),
}));

vi.mock("@/lib/agent", () => ({ runAgent: mocks.runAgent }));

import { dispatch } from "./index";

describe("G2 pipeline dispatch", () => {
  beforeEach(() => mocks.runAgent.mockClear());

  it("validates and forwards committed sighting and confirmation events", async () => {
    const sighting = { kind: "sighting" as const, sightingId: "00000000-0000-4000-8000-000000000021" };
    await dispatch(sighting);
    expect(mocks.runAgent).toHaveBeenCalledWith(sighting);

    const confirmation = {
      kind: "confirmation" as const,
      sightingId: "00000000-0000-4000-8000-000000000021",
      petId: "00000000-0000-4000-8000-000000000001",
      candidateId: "00000000-0000-4000-8000-000000000051",
    };
    await dispatch(confirmation);
    expect(mocks.runAgent).toHaveBeenCalledWith(confirmation);
    expect(mocks.runAgent).toHaveBeenCalledTimes(2);
  });

  it("processes a repeated committed event only once", async () => {
    const event = { kind: "sighting" as const, sightingId: "00000000-0000-4000-8000-000000000022" };
    const first = await dispatch(event);
    const second = await dispatch(event);
    expect(second).toEqual(first);
    expect(mocks.runAgent).toHaveBeenCalledTimes(1);
  });

  it("rejects an invalid event before dispatching", async () => {
    await expect(dispatch({ kind: "sighting", sightingId: "not-a-uuid" })).rejects.toThrow();
    expect(mocks.runAgent).not.toHaveBeenCalled();
  });
});
