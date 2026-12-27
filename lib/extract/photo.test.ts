import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { LanguageModelV4Like } from "@/lib/llm/fallback";

const capturedRequests: Array<{ hasFilePart: boolean }> = [];

const captureModel: LanguageModelV4Like = {
  specificationVersion: "v4",
  provider: "capture",
  modelId: "capture",
  supportedUrls: {},
  async doGenerate(options) {
    const hasFilePart = options.prompt.some(message => (
      "content" in message && Array.isArray(message.content)
      && message.content.some(part => typeof part === "object" && part !== null && "type" in part && part.type === "file")
    ));
    capturedRequests.push({ hasFilePart });
    return {
      content: [{ type: "text", text: JSON.stringify({ species: "unknown", colours: [], markings: [], size: "unknown" }) }],
      finishReason: { unified: "stop", raw: "stop" },
      usage: {
        inputTokens: { total: 0, noCache: 0, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 0, text: 0, reasoning: 0 },
      },
      warnings: [],
    };
  },
  async doStream() {
    throw new Error("stream not used");
  },
};

vi.mock("@/lib/llm", () => ({ getModel: () => captureModel }));

import { extract, MAX_PHOTO_BYTES } from "./index";

const photoId = "00000000-0000-4000-8000-000000000094";
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);

afterEach(() => {
  capturedRequests.length = 0;
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("extraction photo loading guards", () => {
  it("skips an oversized photo with a warning instead of buffering it", async () => {
    const directory = await mkdtemp(join(tmpdir(), "pettrail-photo-big-"));
    try {
      await writeFile(join(directory, `${photoId}.png`), Buffer.alloc(MAX_PHOTO_BYTES + 1, 0x89));
      vi.stubEnv("PHOTO_STORAGE_DIR", directory);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const result = await extract({ photoId });
      expect(result.source).toBe("model");
      expect(capturedRequests).toEqual([{ hasFilePart: false }]);
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/limit/));
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });

  it("rejects a symlink inside the storage directory that points outside it", async () => {
    const root = await mkdtemp(join(tmpdir(), "pettrail-photo-root-"));
    const outside = await mkdtemp(join(tmpdir(), "pettrail-photo-outside-"));
    try {
      const secret = join(outside, "outside.png");
      await writeFile(secret, png);
      await mkdir(root, { recursive: true });
      await symlink(secret, join(root, `${photoId}.png`));
      vi.stubEnv("PHOTO_STORAGE_DIR", root);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      const result = await extract({ photoId });
      expect(result.source).toBe("model");
      expect(capturedRequests).toEqual([{ hasFilePart: false }]);
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/escapes/));
    } finally {
      await rm(root, { recursive: true, force: true });
      await rm(outside, { recursive: true, force: true });
    }
  });

  it("logs non-ENOENT photo-resolution errors and falls back without the photo", async () => {
    const root = await mkdtemp(join(tmpdir(), "pettrail-photo-loop-"));
    try {
      await symlink(join(root, `${photoId}.png`), join(root, `${photoId}.png`));
      vi.stubEnv("PHOTO_STORAGE_DIR", root);
      const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
      await extract({ photoId });
      expect(warn).toHaveBeenCalledWith(expect.stringMatching(/cannot resolve photo/));
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
