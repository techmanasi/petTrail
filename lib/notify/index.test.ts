import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  queries: [] as Array<{ sql: string; values: unknown[] | undefined }>,
  alerts: [] as unknown[][],
  candidateRow: null as Record<string, unknown> | null,
  petRow: null as Record<string, unknown> | null,
  homes: [] as Array<Record<string, unknown>>,
  subscriptions: [] as Array<Record<string, unknown>>,
  paused: [] as Array<{ column: string; id: string }>,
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
      const row = state.candidateRow;
      const allowed = row
        && (!sql.includes("action = 'push'") || row.action === "push" || (row.method === "text" && row.wantsText === true))
        && (!sql.includes("method = 'photo'") || row.method === "photo"
        || (row.method === "text" && row.wantsText === true));
      return { rows: allowed ? [row] : [], rowCount: allowed ? 1 : 0 };
    }
    if (/^SELECT 1 FROM alerts/.test(sql)) {
      const matching = state.alerts.some(alert => {
        if (sql.includes("candidate_id IS NULL")) return alert[2] === null && alert[1] === values?.[0]
          && alert[3] === values?.[1] && alert[4] === values?.[2];
        return alert[2] === values?.[0] && alert[1] === values?.[1] && alert[4] === values?.[2];
      });
      return { rows: matching ? [{ "?column?": 1 }] : [], rowCount: matching ? 1 : 0 };
    }
    if (/FROM pets WHERE id = \$1 AND status = 'lost'/.test(sql)) {
      return { rows: state.petRow ? [state.petRow] : [], rowCount: state.petRow ? 1 : 0 };
    }
    if (/FROM home_areas/.test(sql)) return { rows: state.homes, rowCount: state.homes.length };
    if (/FROM push_subscriptions/.test(sql)) return { rows: state.subscriptions, rowCount: state.subscriptions.length };
    if (/^SELECT id FROM owners/.test(sql)) {
      const rows = state.paused.filter(entry => sql.includes(entry.column)).map(entry => ({ id: entry.id }));
      return { rows, rowCount: rows.length };
    }
    if (/^INSERT INTO alerts/.test(sql)) {
      state.alerts.push(values ?? []);
      return { rows: [], rowCount: 1 };
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  });
  return { pool: { query }, default: { query } };
});

import { notify, shareLink } from "./index";
import { isPushEndpoint } from "./push-hosts";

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
    state.paused = [];
    state.candidateRow = {
      candidateId: ids.candidate, petId: ids.pet, ownerId: ids.owner, name: "Pip",
      species: "cat", generalArea: "Paper Park", action: "push", method: "photo",
      retentionUntil: "2027-01-31T00:00:00Z",
    };
    state.petRow = {
      id: ids.pet, ownerId: ids.owner, species: "cat", lat: 12.34, lon: 45.67,
      generalArea: "Paper Park", retentionUntil: "2027-01-31T00:00:00Z",
    };
    state.homes = [{
      ownerId: ids.nearbyOwner, roundedLat: 12.3405, roundedLon: 45.6705,
      generalArea: "Paper Park", retentionUntil: "2027-01-31T00:00:00Z",
    }];
    state.subscriptions = [{ ownerId: ids.owner, endpoint: "https://fcm.googleapis.com/fcm/send/abc", p256dh: "key", auth: "auth" }];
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

  it("drops an alert for an owner who paused that kind, and only that kind", async () => {
    process.env.VAPID_PUBLIC_KEY = "public-test-key";
    process.env.VAPID_PRIVATE_KEY = "private-test-key";
    state.paused = [{ column: "nearby_alerts_paused_until", id: ids.owner }];
    expect(await notify({ kind: "candidate", candidateId: ids.candidate })).toEqual({ delivered: 1, skipped: 0 });

    state.alerts = [];
    webpush.sendNotification.mockClear();
    state.paused = [{ column: "sighting_alerts_paused_until", id: ids.owner }];
    expect(await notify({ kind: "candidate", candidateId: ids.candidate })).toEqual({ delivered: 0, skipped: 1 });
    expect(webpush.sendNotification).not.toHaveBeenCalled();
    expect(state.alerts[0][5]).toBe("paused");
  });

  it("pushes a text match the owner asked for, and says how it was compared", async () => {
    process.env.VAPID_PUBLIC_KEY = "public-test-key";
    process.env.VAPID_PRIVATE_KEY = "private-test-key";
    state.candidateRow = { ...state.candidateRow, action: "queue", method: "text", wantsText: true };
    await notify({ kind: "candidate", candidateId: ids.candidate });
    expect(String((webpush.sendNotification.mock.calls[0] as unknown[])[1])).toContain("Compared by words only, not photos.");
  });

  it("never pushes a queued photo candidate, or a text one the owner did not ask for", async () => {
    process.env.VAPID_PUBLIC_KEY = "public-test-key";
    process.env.VAPID_PRIVATE_KEY = "private-test-key";
    for (const candidate of [
      { action: "queue", method: "text" },
      { action: "queue", method: "photo" },
      { action: "push", method: "text" },
    ]) {
      state.alerts = [];
      state.candidateRow = { ...state.candidateRow, ...candidate };
      expect(await notify({ kind: "candidate", candidateId: ids.candidate })).toEqual({ delivered: 0, skipped: 0 });
      expect(state.alerts).toHaveLength(0);
      expect(webpush.sendNotification).not.toHaveBeenCalled();
    }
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
      { ownerId: ids.owner, endpoint: "https://fcm.googleapis.com/fcm/send/ok", p256dh: "key1", auth: "auth1" },
      { ownerId: ids.owner, endpoint: "https://fcm.googleapis.com/fcm/send/fail", p256dh: "key2", auth: "auth2" },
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
    expect(payload.url).toBe(`http://localhost:3100/match/${ids.candidate}`);
    expect(payload.title).toContain("Possible");
    expect(state.alerts[0][4]).toBe("candidate");
    expect(state.alerts[0][5]).toBe("delivered");
  });

  it("does not push the same candidate alert twice", async () => {
    process.env.VAPID_PUBLIC_KEY = "public-test-key";
    process.env.VAPID_PRIVATE_KEY = "private-test-key";
    const first = await notify({ kind: "candidate", candidateId: ids.candidate });
    expect(first).toEqual({ delivered: 1, skipped: 0 });
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
    const second = await notify({ kind: "candidate", candidateId: ids.candidate });
    expect(second).toEqual({ delivered: 0, skipped: 0 });
    expect(webpush.sendNotification).toHaveBeenCalledTimes(1);
    expect(state.alerts).toHaveLength(1);
  });

  it("sends nearby alerts only to opted-in home areas", async () => {
    state.subscriptions = [{
      ownerId: ids.nearbyOwner, endpoint: "https://fcm.googleapis.com/fcm/send/near", p256dh: "key", auth: "auth",
    }];
    const result = await notify({ kind: "nearby", petId: ids.pet });
    expect(result).toEqual({ delivered: 0, skipped: 1 });
    expect(state.alerts).toHaveLength(1);
    expect(state.alerts[0][1]).toBe(ids.nearbyOwner);
    expect(state.alerts[0][2]).toBeNull();
    expect(state.alerts[0][4]).toBe("nearby");
    expect(state.queries.find(query => /FROM home_areas/.test(query.sql))?.sql).toContain("c.withdrawn_at IS NULL");

    state.homes = [];
    state.alerts = [];
    expect(await notify({ kind: "nearby", petId: ids.pet })).toEqual({ delivered: 0, skipped: 0 });
    expect(state.alerts).toHaveLength(0);
  });

  it("excludes nearby home areas outside the pet's area and distance", async () => {
    state.homes = [
      {
        ownerId: ids.nearbyOwner, roundedLat: 12.3405, roundedLon: 45.6705,
        generalArea: "Paper Park North", retentionUntil: "2027-01-31T00:00:00Z",
      },
      {
        ownerId: "00000000-0000-4000-8000-000000000013", roundedLat: 51.5, roundedLon: -0.12,
        generalArea: "Far Town", retentionUntil: "2027-01-31T00:00:00Z",
      },
    ];
    state.subscriptions = [
      { ownerId: ids.nearbyOwner, endpoint: "https://fcm.googleapis.com/fcm/send/near", p256dh: "key1", auth: "auth1" },
      { ownerId: "00000000-0000-4000-8000-000000000013", endpoint: "https://fcm.googleapis.com/fcm/send/far", p256dh: "key2", auth: "auth2" },
    ];
    const result = await notify({ kind: "nearby", petId: ids.pet });
    expect(result).toEqual({ delivered: 0, skipped: 1 });
    expect(state.alerts).toHaveLength(1);
    expect(state.alerts[0][1]).toBe(ids.nearbyOwner);
  });

  it("does not send the same nearby alert to an owner twice", async () => {
    state.subscriptions = [{
      ownerId: ids.nearbyOwner, endpoint: "https://fcm.googleapis.com/fcm/send/near", p256dh: "key", auth: "auth",
    }];
    await notify({ kind: "nearby", petId: ids.pet });
    await notify({ kind: "nearby", petId: ids.pet });
    expect(state.alerts).toHaveLength(1);
  });

  it("rejects malformed notification requests", async () => {
    await expect(notify({ kind: "candidate", candidateId: "bad" } as never)).rejects.toThrow();
  });

  it("skips expired subscriptions and addresses outside the push services", async () => {
    process.env.VAPID_PUBLIC_KEY = "public-test-key";
    process.env.VAPID_PRIVATE_KEY = "private-test-key";
    state.subscriptions = [{ ownerId: ids.owner, endpoint: "https://internal.example/hook", p256dh: "key", auth: "auth" }];
    expect(await notify({ kind: "candidate", candidateId: ids.candidate })).toEqual({ delivered: 0, skipped: 0 });
    expect(webpush.sendNotification).not.toHaveBeenCalled();
    expect(state.queries.find(query => /FROM push_subscriptions/.test(query.sql))?.sql).toContain("retention_until > now()");
  });
});

describe("push service hosts", () => {
  it("accepts the browser vendors and nothing else", () => {
    for (const url of ["https://fcm.googleapis.com/fcm/send/a", "https://updates.push.services.mozilla.com/wpush/v2/a",
      "https://wns2-par02p.notify.windows.com/w/?token=a", "https://web.push.apple.com/a"]) expect(isPushEndpoint(url), url).toBe(true);
    for (const url of ["http://fcm.googleapis.com/a", "https://fcm.googleapis.com.example.invalid/a", "https://evilpush.apple.com/a",
      "https://fcm.googleapis.com:8443/a", "https://user@fcm.googleapis.com/a", "https://push.example.com/a", "https://127.0.0.1/a",
      "nonsense"]) expect(isPushEndpoint(url), url).toBe(false);
  });
});
