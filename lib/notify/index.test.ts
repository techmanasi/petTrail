import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  queries: [] as Array<{ sql: string; values: unknown[] | undefined }>,
  alerts: [] as unknown[][],
  candidateRow: null as Record<string, unknown> | null,
  petRow: null as Record<string, unknown> | null,
  homes: [] as Array<Record<string, unknown>>,
  subscriptions: [] as Array<Record<string, unknown>>,
}));

const webpush = vi.hoisted(() => ({
  setVapidDetails: vi.fn(),
  sendNotification: vi.fn(async () => ({ statusCode: 201 })),
}));

vi.mock("web-push", () => ({ default: webpush, ...webpush }));

vi.mock("@/lib/db/client", () => {
  const query = vi.fn(async (sql: string, values?: unknown[]) => {
    state.queries.push({ sql, values });
    if (/FROM match_candidates c/.test(sql)) {
      return { rows: state.candidateRow ? [state.candidateRow] : [], rowCount: state.candidateRow ? 1 : 0 };
    }
    if (/FROM pets WHERE id = \$1 AND status = 'lost'/.test(sql)) {
      return { rows: state.petRow ? [state.petRow] : [], rowCount: state.petRow ? 1 : 0 };
    }
    if (/FROM home_areas/.test(sql)) return { rows: state.homes, rowCount: state.homes.length };
    if (/FROM push_subscriptions/.test(sql)) return { rows: state.subscriptions, rowCount: state.subscriptions.length };
    if (/^INSERT INTO alerts/.test(sql)) {
      state.alerts.push(values ?? []);
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  });
  return { pool: { query }, default: { query } };
});

import { notify, shareLink } from "./index";

const ids = {
  candidate: "00000000-0000-4000-8000-000000000051",
  pet: "00000000-0000-4000-8000-000000000001",
  owner: "00000000-0000-4000-8000-000000000011",
  nearbyOwner: "00000000-0000-4000-8000-000000000012",
};

const ENV_KEYS = [
  "VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT",
  "APP_URL", "PUBLIC_BASE_URL", "PUBLIC_URL", "NEXT_PUBLIC_APP_URL", "BASE_URL",
] as const;
const savedEnv: Record<string, string | undefined> = {};
for (const key of ENV_KEYS) savedEnv[key] = process.env[key];

describe("N1 notify and share link", () => {
  beforeEach(() => {
    state.queries = [];
    state.alerts = [];
    state.candidateRow = {
      candidateId: ids.candidate, petId: ids.pet, ownerId: ids.owner, name: "Pip",
      species: "cat", generalArea: "Paper Park", retentionUntil: "2027-01-31T00:00:00Z",
    };
    state.petRow = {
      id: ids.pet, ownerId: ids.owner, species: "cat", generalArea: "Paper Park",
      retentionUntil: "2027-01-31T00:00:00Z",
    };
    state.homes = [{ ownerId: ids.nearbyOwner, retentionUntil: "2027-01-31T00:00:00Z" }];
    state.subscriptions = [{ ownerId: ids.owner, endpoint: "https://push.example/abc", p256dh: "key", auth: "auth" }];
    webpush.setVapidDetails.mockClear();
    webpush.sendNotification.mockReset();
    webpush.sendNotification.mockResolvedValue({ statusCode: 201 });
    for (const key of ENV_KEYS) delete process.env[key];
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
    }
    vi.restoreAllMocks();
  });

  it("builds a share link from the configured app URL", async () => {
    expect(await shareLink(ids.pet)).toBe(`http://localhost:3100/share/${ids.pet}`);
    process.env.APP_URL = "https://pettrail.example/";
    expect(await shareLink(ids.pet)).toBe(`https://pettrail.example/share/${ids.pet}`);
  });

  it("records an alert and logs a no-op when VAPID keys are unset", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const result = await notify({ kind: "candidate", candidateId: ids.candidate });
    expect(result).toEqual({ delivered: 0, skipped: 1 });
    expect(webpush.setVapidDetails).not.toHaveBeenCalled();
    expect(webpush.sendNotification).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining("VAPID"));
    expect(state.alerts).toHaveLength(1);
    expect(state.alerts[0][4]).toBe("candidate");
    expect(state.alerts[0][5]).toBe("skipped");
  });

  it("delivers push payloads with VAPID details and counts failures as skipped", async () => {
    process.env.VAPID_PUBLIC_KEY = "public-test-key";
    process.env.VAPID_PRIVATE_KEY = "private-test-key";
    process.env.VAPID_SUBJECT = "mailto:test@pettrail.example";
    state.subscriptions = [
      { ownerId: ids.owner, endpoint: "https://push.example/ok", p256dh: "key1", auth: "auth1" },
      { ownerId: ids.owner, endpoint: "https://push.example/fail", p256dh: "key2", auth: "auth2" },
    ];
    webpush.sendNotification
      .mockResolvedValueOnce({ statusCode: 201 })
      .mockRejectedValueOnce(new Error("gone"));

    const result = await notify({ kind: "candidate", candidateId: ids.candidate });
    expect(result).toEqual({ delivered: 1, skipped: 1 });
    expect(webpush.setVapidDetails).toHaveBeenCalledWith(
      "mailto:test@pettrail.example", "public-test-key", "private-test-key",
    );
    expect(webpush.sendNotification).toHaveBeenCalledTimes(2);
    const payload = JSON.parse(String((webpush.sendNotification.mock.calls[0] as unknown[])[1]));
    expect(payload.url).toBe(`http://localhost:3100/share/${ids.pet}`);
    expect(payload.title).toContain("Possible");
    expect(state.alerts[0][4]).toBe("candidate");
    expect(state.alerts[0][5]).toBe("delivered");
  });

  it("sends nearby alerts only to opted-in home areas", async () => {
    state.subscriptions = [{
      ownerId: ids.nearbyOwner, endpoint: "https://push.example/near", p256dh: "key", auth: "auth",
    }];
    const result = await notify({ kind: "nearby", petId: ids.pet });
    expect(result).toEqual({ delivered: 0, skipped: 1 });
    expect(state.alerts).toHaveLength(1);
    expect(state.alerts[0][1]).toBe(ids.nearbyOwner);
    expect(state.alerts[0][2]).toBeNull();
    expect(state.alerts[0][4]).toBe("nearby");

    state.homes = [];
    state.alerts = [];
    expect(await notify({ kind: "nearby", petId: ids.pet })).toEqual({ delivered: 0, skipped: 0 });
    expect(state.alerts).toHaveLength(0);
  });

  it("rejects malformed notification requests", async () => {
    await expect(notify({ kind: "candidate", candidateId: "bad" } as never)).rejects.toThrow();
  });
});
