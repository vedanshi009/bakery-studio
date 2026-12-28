import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_DIGEST_TTL_SECONDS,
  DEFAULT_SAFETY_MARGIN_MS,
  DEFAULT_URGENT_TTL_SECONDS,
  PUSH_TIMEOUT_MS,
  buildReminderPayload,
  computeReminderTtlSeconds,
  runReminderWorker,
  type ClaimedReminder,
  type DailyDigestCounts,
  type PushPayload,
  type PushSendOptions,
  type PushSendResult,
  type PushSubscriptionRecord,
  type ReminderWorkerStore,
} from "../src/lib/reminder-worker";

const baseSub: PushSubscriptionRecord = {
  endpoint: "https://fcm.googleapis.com/fcm/send/synthetic-device-1",
  p256dh: "p256dh-synthetic",
  auth_secret: "auth-synthetic",
};

const secondSub: PushSubscriptionRecord = {
  endpoint: "https://fcm.googleapis.com/fcm/send/synthetic-device-2",
  p256dh: "p256dh-synthetic-2",
  auth_secret: "auth-synthetic-2",
};

const baseDigestCounts: DailyDigestCounts = {
  today_date: "2026-12-27",
  tomorrow_date: "2026-12-28",
  orders_due_tomorrow: 2,
  orders_due_today_or_overdue: 1,
  relevant_tasks: 3,
};

function makeReminder(
  patch: Partial<ClaimedReminder> = {},
): ClaimedReminder {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    kind: "urgent",
    order_id: "22222222-2222-4222-8222-222222222222",
    schedule_revision: 1,
    scheduled_at: "2026-12-27T12:30:00.000Z",
    attempts: 0,
    claim_token: "33333333-3333-4333-8333-333333333333",
    expires_at: null,
    ...patch,
  };
}

function makeFakeStore(overrides: Partial<ReminderWorkerStore> = {}) {
  const store: ReminderWorkerStore = {
    ensureDailyDigest: vi.fn().mockResolvedValue(null),
    claimDueReminders: vi.fn().mockResolvedValue([]),
    getDailyDigestCounts: vi.fn().mockResolvedValue(baseDigestCounts),
    getOwnerPushSubscriptions: vi.fn().mockResolvedValue([baseSub]),
    recordPushSubscriptionResult: vi.fn().mockResolvedValue(undefined),
    completeReminderClaim: vi.fn().mockResolvedValue("accepted"),
    ...overrides,
  };
  return store;
}

describe("buildReminderPayload", () => {
  it("keeps urgent notifications generic and lock-screen safe", () => {
    const payload = buildReminderPayload(
      { id: "rem-1", kind: "urgent" },
      baseDigestCounts,
    );
    expect(payload).toEqual({
      title: "Cakewalk · Urgent order",
      body: "An order needs attention soon. Open Cakewalk to review.",
      tag: "cakewalk-urgent-rem-1",
    });
  });

  it("summarizes only integer counts for the 6 PM IST daily digest", () => {
    const payload = buildReminderPayload(
      { id: "dig-1", kind: "daily_digest" },
      baseDigestCounts,
    );
    expect(payload).toEqual({
      title: "Cakewalk · Evening summary",
      body: "2 orders tomorrow · 1 order due or overdue · 3 tasks on Today. Open Cakewalk to review.",
      tag: "cakewalk-digest-2026-12-27",
    });
  });

  it("returns null when the daily digest has nothing to report", () => {
    const payload = buildReminderPayload(
      { id: "dig-1", kind: "daily_digest" },
      {
        ...baseDigestCounts,
        orders_due_tomorrow: 0,
        orders_due_today_or_overdue: 0,
        relevant_tasks: 0,
      },
    );
    expect(payload).toBeNull();
  });
});

describe("runReminderWorker", () => {
  const fixedNow = new Date("2026-12-27T12:35:00.000Z");

  it("sends urgent and daily_digest reminders and logs structured JSON without PII or endpoints", async () => {
    const digest = makeReminder({
      id: "dig-1",
      kind: "daily_digest",
      order_id: null,
      schedule_revision: 0,
    });
    const urgent = makeReminder({ id: "urg-1", kind: "urgent" });
    const store = makeFakeStore({
      ensureDailyDigest: vi.fn().mockResolvedValue("dig-1"),
      claimDueReminders: vi.fn().mockResolvedValue([urgent, digest]),
    });
    const sent: PushPayload[] = [];
    const logs: Record<string, unknown>[] = [];

    const summary = await runReminderWorker({
      store,
      now: () => fixedNow,
      log: (event) => logs.push(event),
      sendPush: async (_sub, payload): Promise<PushSendResult> => {
        sent.push(payload);
        return { ok: true };
      },
    });

    expect(summary).toMatchObject({
      ensuredDigestId: "dig-1",
      claimed: 2,
      accepted: 2,
      deferredNoDevices: 0,
      retried: 0,
      failed: 0,
      expired: 0,
      stoppedForDeadline: 0,
    });
    expect(sent).toHaveLength(2);
    expect(store.getDailyDigestCounts).toHaveBeenCalledTimes(1);
    const serializedLogs = JSON.stringify(logs);
    expect(serializedLogs).not.toContain(baseSub.endpoint);
    expect(serializedLogs).not.toContain(baseSub.p256dh);
    expect(serializedLogs).not.toContain(baseSub.auth_secret);
  });

  it("defers claimed reminders without consuming retries when no devices are active", async () => {
    const reminder = makeReminder();
    const store = makeFakeStore({
      claimDueReminders: vi.fn().mockResolvedValue([reminder]),
      getOwnerPushSubscriptions: vi.fn().mockResolvedValue([]),
      completeReminderClaim: vi.fn().mockResolvedValue("deferred"),
    });
    const sendPush = vi.fn();

    const summary = await runReminderWorker({
      store,
      now: () => fixedNow,
      sendPush,
      log: () => {},
    });

    expect(sendPush).not.toHaveBeenCalled();
    expect(summary.deferredNoDevices).toBe(1);
    expect(summary.retried).toBe(0);
    expect(store.completeReminderClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        id: reminder.id,
        claimToken: reminder.claim_token,
        outcome: "no_devices",
      }),
    );
  });

  it("marks no_devices without retry consumption when every subscription returns expired (410)", async () => {
    const reminder = makeReminder();
    const store = makeFakeStore({
      claimDueReminders: vi.fn().mockResolvedValue([reminder]),
      completeReminderClaim: vi.fn().mockResolvedValue("deferred"),
    });

    const summary = await runReminderWorker({
      store,
      now: () => fixedNow,
      log: () => {},
      sendPush: async () => ({
        ok: false,
        statusCode: 410,
        expired: true,
        error: "Subscription expired (HTTP 410)",
      }),
    });

    expect(summary.deferredNoDevices).toBe(1);
    expect(store.recordPushSubscriptionResult).toHaveBeenCalledWith(
      baseSub.endpoint,
      expect.objectContaining({ ok: false, expired: true }),
      fixedNow,
    );
    expect(store.completeReminderClaim).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "no_devices" }),
    );
  });

  it("schedules a fixed-interval retry on transient push failure and accepts partial success", async () => {
    const reminder = makeReminder({ attempts: 1 });
    const storeTransient = makeFakeStore({
      claimDueReminders: vi.fn().mockResolvedValue([reminder]),
      completeReminderClaim: vi.fn().mockResolvedValue("retry_scheduled"),
    });

    const transientSummary = await runReminderWorker({
      store: storeTransient,
      now: () => fixedNow,
      retryDelaySeconds: 300,
      maxAttempts: 3,
      log: () => {},
      sendPush: async () => ({
        ok: false,
        statusCode: 503,
        expired: false,
        error: "Push send failed (HTTP 503)",
      }),
    });

    expect(transientSummary.retried).toBe(1);
    expect(storeTransient.completeReminderClaim).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "retry",
        retryDelaySeconds: 300,
        maxAttempts: 3,
      }),
    );

    const storePartial = makeFakeStore({
      claimDueReminders: vi.fn().mockResolvedValue([reminder]),
      getOwnerPushSubscriptions: vi
        .fn()
        .mockResolvedValue([baseSub, secondSub]),
      completeReminderClaim: vi.fn().mockResolvedValue("accepted"),
    });

    const partialSummary = await runReminderWorker({
      store: storePartial,
      now: () => fixedNow,
      log: () => {},
      sendPush: async (sub) =>
        sub.endpoint === secondSub.endpoint
          ? { ok: true }
          : {
              ok: false,
              statusCode: 500,
              expired: false,
              error: "Push send failed (HTTP 500)",
            },
    });

    expect(partialSummary.accepted).toBe(1);
    expect(storePartial.completeReminderClaim).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: "accepted" }),
    );
  });

  it("expires empty daily digests without sending a push", async () => {
    const digest = makeReminder({
      id: "dig-empty",
      kind: "daily_digest",
      order_id: null,
      schedule_revision: 0,
    });
    const store = makeFakeStore({
      claimDueReminders: vi.fn().mockResolvedValue([digest]),
      getDailyDigestCounts: vi.fn().mockResolvedValue({
        ...baseDigestCounts,
        orders_due_tomorrow: 0,
        orders_due_today_or_overdue: 0,
        relevant_tasks: 0,
      }),
      completeReminderClaim: vi.fn().mockResolvedValue("expired"),
    });
    const sendPush = vi.fn();

    const summary = await runReminderWorker({
      store,
      now: () => fixedNow,
      sendPush,
      log: () => {},
    });

    expect(sendPush).not.toHaveBeenCalled();
    expect(summary.expired).toBe(1);
  });

  it("stops sending new items when remaining Lambda time is below the safety margin", async () => {
    const r1 = makeReminder({ id: "r1" });
    const r2 = makeReminder({ id: "r2" });
    const store = makeFakeStore({
      claimDueReminders: vi.fn().mockResolvedValue([r1, r2]),
    });
    const sendPush = vi.fn().mockResolvedValue({ ok: true });
    let remainingMs = 10_000;

    const summary = await runReminderWorker({
      store,
      now: () => fixedNow,
      safetyMarginMs: 5_000,
      getRemainingTimeMs: () => remainingMs,
      log: () => {},
      sendPush: async (sub, payload) => {
        remainingMs = 2_000;
        return sendPush(sub, payload);
      },
    });

    expect(sendPush).toHaveBeenCalledTimes(1);
    expect(summary.accepted).toBe(1);
    expect(summary.stoppedForDeadline).toBe(1);
  });

  it("bounds notification TTL by reminder validity and expires reminders past expires_at", async () => {
    expect(DEFAULT_SAFETY_MARGIN_MS).toBeGreaterThanOrEqual(
      PUSH_TIMEOUT_MS + 5_000,
    );
    expect(
      computeReminderTtlSeconds(
        { kind: "urgent", expires_at: null },
        fixedNow,
      ),
    ).toBe(DEFAULT_URGENT_TTL_SECONDS);
    expect(
      computeReminderTtlSeconds(
        {
          kind: "daily_digest",
          expires_at: "2026-12-27T18:30:00.000Z", // next IST midnight (6h after 18:00 IST)
        },
        new Date("2026-12-27T12:30:00.000Z"),
      ),
    ).toBe(DEFAULT_DIGEST_TTL_SECONDS);
    expect(
      computeReminderTtlSeconds(
        {
          kind: "daily_digest",
          expires_at: "2026-12-27T12:40:00.000Z",
        },
        fixedNow,
      ),
    ).toBe(300);
    expect(
      computeReminderTtlSeconds(
        {
          kind: "daily_digest",
          expires_at: "2026-12-27T12:30:00.000Z",
        },
        fixedNow,
      ),
    ).toBeNull();

    const expiringSoon = makeReminder({
      id: "ttl-soon",
      kind: "daily_digest",
      order_id: null,
      schedule_revision: 0,
      expires_at: "2026-12-27T12:42:00.000Z",
    });
    const alreadyExpired = makeReminder({
      id: "ttl-expired",
      expires_at: "2026-12-27T12:34:00.000Z",
    });
    const store = makeFakeStore({
      claimDueReminders: vi
        .fn()
        .mockResolvedValue([expiringSoon, alreadyExpired]),
      completeReminderClaim: vi
        .fn()
        .mockImplementation(async ({ outcome }) =>
          outcome === "accepted" ? "accepted" : "expired",
        ),
    });
    const observedTtls: Array<number | undefined> = [];

    const summary = await runReminderWorker({
      store,
      now: () => fixedNow,
      log: () => {},
      sendPush: async (_sub, _payload, options?: PushSendOptions) => {
        observedTtls.push(options?.ttlSeconds);
        return { ok: true };
      },
    });

    expect(observedTtls).toEqual([420]);
    expect(summary.accepted).toBe(1);
    expect(summary.expired).toBe(1);
  });

  it("skips expired subscriptions for remaining reminders in the batch", async () => {
    const r1 = makeReminder({ id: "r1" });
    const r2 = makeReminder({ id: "r2" });
    const store = makeFakeStore({
      claimDueReminders: vi.fn().mockResolvedValue([r1, r2]),
      getOwnerPushSubscriptions: vi
        .fn()
        .mockResolvedValue([baseSub, secondSub]),
    });
    const attempted: Array<{ endpoint: string }> = [];

    const summary = await runReminderWorker({
      store,
      now: () => fixedNow,
      log: () => {},
      sendPush: async (sub) => {
        attempted.push({ endpoint: sub.endpoint });
        if (sub.endpoint === baseSub.endpoint) {
          return {
            ok: false,
            statusCode: 410,
            expired: true,
            error: "Subscription expired (HTTP 410)",
          };
        }
        return { ok: true };
      },
    });

    expect(summary.accepted).toBe(2);
    // baseSub is tried only once across both reminders; secondSub receives both.
    expect(attempted).toEqual([
      { endpoint: baseSub.endpoint },
      { endpoint: secondSub.endpoint },
      { endpoint: secondSub.endpoint },
    ]);
  });

  it("defers remaining reminders without consuming retries if every device expires mid-batch", async () => {
    const r1 = makeReminder({ id: "r1" });
    const r2 = makeReminder({ id: "r2" });
    const store = makeFakeStore({
      claimDueReminders: vi.fn().mockResolvedValue([r1, r2]),
      completeReminderClaim: vi.fn().mockResolvedValue("deferred"),
    });
    const sendPush = vi.fn().mockResolvedValue({
      ok: false,
      statusCode: 410,
      expired: true,
      error: "Subscription expired (HTTP 410)",
    });

    const summary = await runReminderWorker({
      store,
      now: () => fixedNow,
      log: () => {},
      sendPush,
    });

    expect(sendPush).toHaveBeenCalledTimes(1);
    expect(summary.deferredNoDevices).toBe(2);
    expect(summary.retried).toBe(0);
  });

  it("checks remaining execution time before each push within a multi-device reminder", async () => {
    const reminder = makeReminder({ id: "multi-device" });
    const store = makeFakeStore({
      claimDueReminders: vi.fn().mockResolvedValue([reminder]),
      getOwnerPushSubscriptions: vi
        .fn()
        .mockResolvedValue([baseSub, secondSub]),
    });
    let remainingMs = 20_000;
    const sendPush = vi.fn().mockImplementation(async () => {
      remainingMs = 12_000;
      return { ok: true };
    });

    const summary = await runReminderWorker({
      store,
      now: () => fixedNow,
      getRemainingTimeMs: () => remainingMs,
      log: () => {},
      sendPush,
    });

    expect(sendPush).toHaveBeenCalledTimes(1);
    expect(summary.accepted).toBe(0);
    expect(summary.stoppedForDeadline).toBe(1);
    expect(store.completeReminderClaim).not.toHaveBeenCalled();
  });
});
