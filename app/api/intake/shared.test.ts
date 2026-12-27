import { describe, expect, it } from "vitest";
import {
  bodyJson, bodyMultipart, hashAnswer, hashToken, HttpError, MAX_JSON_BODY_BYTES, MAX_MULTIPART_BODY_BYTES, tokenHashMatches, verifyAnswer,
} from "./shared";

const encoder = new TextEncoder();

function streamedRequest(chunks: Uint8Array[], headers: Record<string, string>) {
  let index = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[index++];
      if (chunk) controller.enqueue(chunk);
      else controller.close();
    },
  });
  return new Request("http://test/api/intake", {
    method: "POST", headers, body, duplex: "half",
  } as RequestInit & { duplex: "half" });
}

async function expectTooLarge(promise: Promise<unknown>, code: string) {
  try {
    await promise;
    throw new Error("Expected the body to be rejected.");
  } catch (error) {
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 413, code });
  }
}

describe("bounded request bodies", () => {
  it("accepts a JSON body exactly at the byte cap", async () => {
    const prefix = '{"value":"';
    const suffix = '"}';
    const valueLength = MAX_JSON_BODY_BYTES - encoder.encode(prefix + suffix).byteLength;
    const payload = `${prefix}${"a".repeat(valueLength)}${suffix}`;
    expect(encoder.encode(payload).byteLength).toBe(MAX_JSON_BODY_BYTES);
    const request = streamedRequest([encoder.encode(payload)], { "content-type": "application/json" });
    const parsed = await bodyJson(request) as { value: string };
    expect(parsed.value).toHaveLength(valueLength);
  });

  it.each([undefined, "12"])("rejects chunked JSON over the byte cap with content-length %s", async contentLength => {
    const chunks = [encoder.encode('{"value":"'), encoder.encode("é".repeat(MAX_JSON_BODY_BYTES)), encoder.encode('"}')];
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (contentLength) headers["content-length"] = contentLength;
    await expectTooLarge(bodyJson(streamedRequest(chunks, headers)), "request_too_large");
  });

  it("rejects chunked multipart bodies even with a forged small content-length", async () => {
    const half = Math.floor(MAX_MULTIPART_BODY_BYTES / 2) + 1;
    const chunks = [new Uint8Array(half).fill(97), new Uint8Array(half).fill(98)];
    const request = streamedRequest(chunks, {
      "content-type": "multipart/form-data; boundary=fixture", "content-length": "12",
    });
    await expectTooLarge(bodyMultipart(request), "photo_too_large");
  });

  it("still parses a valid small multipart body split across chunks", async () => {
    const boundary = "fixture-boundary";
    const payload = [
      `--${boundary}\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n{"description":"Fixture"}\r\n`,
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="fixture.txt"\r\nContent-Type: text/plain\r\n\r\nfixture\r\n`,
      `--${boundary}--\r\n`,
    ].join("");
    const bytes = encoder.encode(payload);
    const request = streamedRequest([bytes.slice(0, 31), bytes.slice(31, 97), bytes.slice(97)], {
      "content-type": `multipart/form-data; boundary=${boundary}`,
    });
    const parsed = await bodyMultipart(request) as { metadata: { description: string }; file?: File };
    expect(parsed.metadata).toEqual({ description: "Fixture" });
    expect(parsed.file).toBeInstanceOf(File);
    expect(await parsed.file?.text()).toBe("fixture");
  });
});

describe("tokenHashMatches", () => {
  it("accepts only the matching digest and handles malformed stored values", () => {
    const stored = hashToken("correct fixture token");
    expect(tokenHashMatches("correct fixture token", stored)).toBe(true);
    expect(tokenHashMatches("correct fixture token", stored.toUpperCase())).toBe(true);
    expect(tokenHashMatches("wrong fixture token", stored)).toBe(false);
    expect(tokenHashMatches("correct fixture token", "not-a-sha256-digest")).toBe(false);
    expect(tokenHashMatches("correct fixture token", undefined)).toBe(false);
  });
});

describe("ownership answers", () => {
  it("ignores case and surrounding spaces on both store and check", () => {
    const stored = hashAnswer("  White Tail Tip ");
    expect(verifyAnswer("white tail tip", stored)).toBe(true);
    expect(verifyAnswer(" WHITE TAIL TIP  ", stored)).toBe(true);
    expect(verifyAnswer("black tail tip", stored)).toBe(false);
  });
});
