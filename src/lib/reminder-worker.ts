// Pure, dependency-injected reminder worker core for Cakewalk's simplified MVP.
// Runs inside an AWS Lambda scheduled handler or directly in local Vitest tests.

export const DEFAULT_BATCH_SIZE = 10;
export const DEFAULT_MAX_ATTEMPTS = 3;
export const DEFAULT_RETRY_DELAY_SECONDS = 300;
export const DEFAULT_STALE_CLAIM_SECONDS = 120;
export const PUSH_TIMEOUT_MS = 10_000;
// Reserve time for one push request timeout (10s) plus DB update/cleanup (5s).
export const DEFAULT_SAFETY_MARGIN_MS = PUSH_TIMEOUT_MS + 5_000;
export const DEFAULT_URGENT_TTL_SECONDS = 3_600;
export const DEFAULT_DIGEST_TTL_SECONDS = 6 * 3_600;

export type ClaimedReminderKind = "urgent" | "daily_digest";

export type ClaimedReminder = {
  id: string;
  kind: ClaimedReminderKind;
  order_id: string | null;
  schedule_revision: number;
  scheduled_at: string;
  attempts: number;
  claim_token: string;
  expires_at: string | null;
};

export type DailyDigestCounts = {
  today_date: string;
  tomorrow_date: string;
  orders_due_tomorrow: number;
  orders_due_today_or_overdue: number;
  relevant_tasks: number;
};

export type PushSubscriptionRecord = {
  endpoint: string;
  p256dh: string;
  auth_secret: string;
};

export type PushPayload = {
  title: string;
  body: string;
  tag: string;
};

export type PushSendResult =
  | { ok: true }
  | { ok: false; statusCode: number; expired: boolean; error: string };

export type ReminderOutcome =
  | "accepted"
  | "no_devices"
  | "retry"
  | "expired"
  | "invalidated";

export interface ReminderWorkerStore {
  ensureDailyDigest(now: Date): Promise<string | null>;
  claimDueReminders(
    now: Date,
    batchSize: number,
    staleClaimSeconds: number,
  ): Promise<ClaimedReminder[]>;
  getDailyDigestCounts(now: Date): Promise<DailyDigestCounts>;
  getOwnerPushSubscriptions(): Promise<PushSubscriptionRecord[]>;
  recordPushSubscriptionResult(
    endpoint: string,
    result: PushSendResult,
    now: Date,
  ): Promise<void>;
  completeReminderClaim(input: {
    id: string;
    claimToken: string;
    outcome: ReminderOutcome;
    now: Date;
    retryDelaySeconds: number;
    maxAttempts: number;
    error?: string;
  }): Promise<string>;
}

export type ReminderWorkerLogger = (event: Record<string, unknown>) => void;

export type PushSendOptions = {
  ttlSeconds: number;
};

export interface ReminderWorkerDeps {
  store: ReminderWorkerStore;
  sendPush: (
    subscription: PushSubscriptionRecord,
    payload: PushPayload,
    options?: PushSendOptions,
  ) => Promise<PushSendResult>;
  now?: () => Date;
  getRemainingTimeMs?: () => number;
  log?: ReminderWorkerLogger;
  batchSize?: number;
  maxAttempts?: number;
  retryDelaySeconds?: number;
  staleClaimSeconds?: number;
  safetyMarginMs?: number;
}

export type WorkerRunSummary = {
  ensuredDigestId: string | null;
  claimed: number;
  accepted: number;
  deferredNoDevices: number;
  retried: number;
  failed: number;
  expired: number;
  ignored: number;
  stoppedForDeadline: number;
  durationMs: number;
};

function plural(count: number, singular: string, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

/**
 * Builds a lock-screen-safe push payload.
 * Never includes customer names, phone numbers, addresses, flavours,
 * inscriptions, prices, or task titles.
 * Returns null for an empty daily digest so the baker is not spammed.
 */
export function buildReminderPayload(
  reminder: Pick<ClaimedReminder, "id" | "kind">,
  counts: DailyDigestCounts | null,
): PushPayload | null {
  if (reminder.kind === "urgent") {
    return {
      title: "Cakewalk · Urgent order",
      body: "An order needs attention soon. Open Cakewalk to review.",
      tag: `cakewalk-urgent-${reminder.id}`,
    };
  }

  if (!counts) return null;

  const parts: string[] = [];
  if (counts.orders_due_tomorrow > 0) {
    parts.push(`${plural(counts.orders_due_tomorrow, "order")} tomorrow`);
  }
  if (counts.orders_due_today_or_overdue > 0) {
    parts.push(
      `${plural(counts.orders_due_today_or_overdue, "order")} due or overdue`,
    );
  }
  if (counts.relevant_tasks > 0) {
    parts.push(`${plural(counts.relevant_tasks, "task")} on Today`);
  }

  if (parts.length === 0) {
    return null;
  }

  return {
    title: "Cakewalk · Evening summary",
    body: `${parts.join(" · ")}. Open Cakewalk to review.`,
    tag: `cakewalk-digest-${counts.today_date}`,
  };
}

/**
 * Computes a Web Push TTL bounded by both a sensible kind default and the
 * reminder's remaining validity window (`expires_at`).
 * Returns null if the reminder has already expired.
 */
export function computeReminderTtlSeconds(
  reminder: Pick<ClaimedReminder, "kind" | "expires_at">,
  now: Date,
): number | null {
  const maxTtl =
    reminder.kind === "daily_digest"
      ? DEFAULT_DIGEST_TTL_SECONDS
      : DEFAULT_URGENT_TTL_SECONDS;

  if (!reminder.expires_at) {
    return maxTtl;
  }

  const remainingSeconds = Math.floor(
    (Date.parse(reminder.expires_at) - now.getTime()) / 1000,
  );
  if (remainingSeconds <= 0) {
    return null;
  }

  return Math.min(maxTtl, remainingSeconds);
}

function defaultLogger(event: Record<string, unknown>) {
  console.log(JSON.stringify(event));
}

export async function runReminderWorker(
  deps: ReminderWorkerDeps,
): Promise<WorkerRunSummary> {
  const startedAt = Date.now();
  const clock = deps.now ?? (() => new Date());
  const remaining = deps.getRemainingTimeMs ?? (() => Number.POSITIVE_INFINITY);
  const log = deps.log ?? defaultLogger;

  const batchSize = deps.batchSize ?? DEFAULT_BATCH_SIZE;
  const maxAttempts = deps.maxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const retryDelaySeconds =
    deps.retryDelaySeconds ?? DEFAULT_RETRY_DELAY_SECONDS;
  const staleClaimSeconds =
    deps.staleClaimSeconds ?? DEFAULT_STALE_CLAIM_SECONDS;
  const safetyMarginMs = deps.safetyMarginMs ?? DEFAULT_SAFETY_MARGIN_MS;

  const summary: WorkerRunSummary = {
    ensuredDigestId: null,
    claimed: 0,
    accepted: 0,
    deferredNoDevices: 0,
    retried: 0,
    failed: 0,
    expired: 0,
    ignored: 0,
    stoppedForDeadline: 0,
    durationMs: 0,
  };

  const runTime = clock();
  summary.ensuredDigestId = await deps.store.ensureDailyDigest(runTime);

  const claimed = await deps.store.claimDueReminders(
    runTime,
    batchSize,
    staleClaimSeconds,
  );
  summary.claimed = claimed.length;

  if (claimed.length === 0) {
    summary.durationMs = Date.now() - startedAt;
    log({
      event: "reminder_worker_run",
      ...summary,
    });
    return summary;
  }

  const subscriptions = await deps.store.getOwnerPushSubscriptions();

  if (subscriptions.length === 0) {
    for (const reminder of claimed) {
      const result = await deps.store.completeReminderClaim({
        id: reminder.id,
        claimToken: reminder.claim_token,
        outcome: "no_devices",
        now: clock(),
        retryDelaySeconds,
        maxAttempts,
        error: "No active push subscriptions",
      });
      if (result === "deferred") summary.deferredNoDevices += 1;
      else if (result === "ignored") summary.ignored += 1;
      log({
        event: "reminder_outcome",
        reminderId: reminder.id,
        kind: reminder.kind,
        attempts: reminder.attempts,
        outcome: result,
        reason: "no_active_subscriptions",
      });
    }
    summary.durationMs = Date.now() - startedAt;
    log({
      event: "reminder_worker_run",
      ...summary,
    });
    return summary;
  }

  let digestCounts: DailyDigestCounts | null = null;
  let digestLoaded = false;
  const expiredEndpoints = new Set<string>();
  let deadlineReached = false;

  for (let i = 0; i < claimed.length; i += 1) {
    if (remaining() < safetyMarginMs) {
      // Remaining claimed rows stay claimed until stale-claim recovery reclaims them.
      summary.stoppedForDeadline = claimed.length - i;
      log({
        event: "reminder_deadline_reached",
        remainingMs: remaining(),
        deferredToRecovery: summary.stoppedForDeadline,
      });
      break;
    }

    const reminder = claimed[i];
    const activeSubscriptions = subscriptions.filter(
      (sub) => !expiredEndpoints.has(sub.endpoint),
    );
    if (activeSubscriptions.length === 0) {
      const result = await deps.store.completeReminderClaim({
        id: reminder.id,
        claimToken: reminder.claim_token,
        outcome: "no_devices",
        now: clock(),
        retryDelaySeconds,
        maxAttempts,
        error: "No active push subscriptions",
      });
      if (result === "deferred") summary.deferredNoDevices += 1;
      else if (result === "ignored") summary.ignored += 1;
      log({
        event: "reminder_outcome",
        reminderId: reminder.id,
        kind: reminder.kind,
        attempts: reminder.attempts,
        outcome: result,
        reason: "no_active_subscriptions",
      });
      continue;
    }

    if (reminder.kind === "daily_digest" && !digestLoaded) {
      digestCounts = await deps.store.getDailyDigestCounts(clock());
      digestLoaded = true;
    }

    const payload = buildReminderPayload(reminder, digestCounts);
    if (!payload) {
      const result = await deps.store.completeReminderClaim({
        id: reminder.id,
        claimToken: reminder.claim_token,
        outcome: "expired",
        now: clock(),
        retryDelaySeconds,
        maxAttempts,
        error: "No pending orders or tasks for digest",
      });
      if (result === "expired") summary.expired += 1;
      else if (result === "ignored") summary.ignored += 1;
      log({
        event: "reminder_outcome",
        reminderId: reminder.id,
        kind: reminder.kind,
        attempts: reminder.attempts,
        outcome: result,
        reason: "empty_digest",
      });
      continue;
    }

    const ttlSeconds = computeReminderTtlSeconds(reminder, clock());
    if (ttlSeconds === null) {
      const result = await deps.store.completeReminderClaim({
        id: reminder.id,
        claimToken: reminder.claim_token,
        outcome: "expired",
        now: clock(),
        retryDelaySeconds,
        maxAttempts,
        error: "Reminder expired before send",
      });
      if (result === "expired") summary.expired += 1;
      else if (result === "ignored") summary.ignored += 1;
      log({
        event: "reminder_outcome",
        reminderId: reminder.id,
        kind: reminder.kind,
        attempts: reminder.attempts,
        outcome: result,
        reason: "expired_before_send",
      });
      continue;
    }

    // External-send race note: the order could be cancelled or rescheduled in
    // Postgres while these HTTP sends are in flight. completeReminderClaim will
    // ignore stale tokens, but an already-sent push cannot be recalled.
    let anyAccepted = false;
    let allExpired = true;
    let lastError: string | undefined;

    for (const subscription of activeSubscriptions) {
      if (remaining() < safetyMarginMs) {
        deadlineReached = true;
        summary.stoppedForDeadline = claimed.length - i;
        log({
          event: "reminder_deadline_reached",
          reminderId: reminder.id,
          remainingMs: remaining(),
          deferredToRecovery: summary.stoppedForDeadline,
        });
        break;
      }

      const sendResult = await deps.sendPush(subscription, payload, {
        ttlSeconds,
      });
      await deps.store.recordPushSubscriptionResult(
        subscription.endpoint,
        sendResult,
        clock(),
      );

      if (sendResult.ok) {
        anyAccepted = true;
        allExpired = false;
      } else {
        if (sendResult.expired) {
          expiredEndpoints.add(subscription.endpoint);
        } else {
          allExpired = false;
        }
        lastError = sendResult.error;
      }
    }

    if (deadlineReached) {
      break;
    }

    const outcome: ReminderOutcome = anyAccepted
      ? "accepted"
      : allExpired
        ? "no_devices"
        : "retry";

    const result = await deps.store.completeReminderClaim({
      id: reminder.id,
      claimToken: reminder.claim_token,
      outcome,
      now: clock(),
      retryDelaySeconds,
      maxAttempts,
      error: lastError,
    });

    if (result === "accepted") summary.accepted += 1;
    else if (result === "deferred") summary.deferredNoDevices += 1;
    else if (result === "retry_scheduled") summary.retried += 1;
    else if (result === "failed") summary.failed += 1;
    else if (result === "ignored") summary.ignored += 1;

    log({
      event: "reminder_outcome",
      reminderId: reminder.id,
      kind: reminder.kind,
      attempts:
        outcome === "no_devices" ? reminder.attempts : reminder.attempts + 1,
      outcome: result,
      devicesAttempted: activeSubscriptions.length,
      ttlSeconds,
      error: anyAccepted ? undefined : lastError,
    });
  }

  summary.durationMs = Date.now() - startedAt;
  log({
    event: "reminder_worker_run",
    ...summary,
  });
  return summary;
}
