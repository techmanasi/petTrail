import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { acceptedTerms, keepTrainingCopy } from "./training";

describe("training copy", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("writes to the local folder when no bucket is set", async () => {
    const directory = await mkdtemp(join(tmpdir(), "training-"));
    vi.stubEnv("TRAINING_BUCKET", "");
    vi.stubEnv("TRAINING_DIR", directory);
    await keepTrainingCopy("abc", new Uint8Array([1, 2, 3]));
    expect([...await readFile(join(directory, "abc.jpg"))]).toEqual([1, 2, 3]);
  });

  it("asks only for the notice version that includes the terms", async () => {
    const query = vi.fn(async () => ({ rows: [] }));
    expect(await acceptedTerms({ query } as never, { kind: "owner", id: "o", cookie: null })).toBe(false);
    expect((query.mock.calls[0] as unknown as [string, unknown[]])[1]).toEqual(["o", "2"]);
  });
});
