import { createClient } from "@supabase/supabase-js";
import { sendNotification } from "web-push";
import { supportedEndpoint } from "./push";
import { loadSecrets } from "./reminder-secrets";
import {
  DEFAULT_URGENT_TTL_SECONDS,
  PUSH_TIMEOUT_MS,
  runReminderWorker,
  type ClaimedReminder,
  type DailyDigestCounts,
  type PushPayload,
  type PushSendOptions,
  type PushSendResult,
  type PushSubscriptionRecord,
  type ReminderWorkerStore,
  type WorkerRunSummary,
} from "./reminder-worker";

type LambdaContext = {
  getRemainingTimeInMillis?: () => number;
};

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export function createSupabaseReminderStore(
  supabaseUrl: string,
  serviceRoleKey: string,
): ReminderWorkerStore {
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });

  return {
    async ensureDailyDigest(now: Date): Promise<string | null> {
      const { data, error } = await supabase.rpc("ensure_daily_digest", {
        p_now: now.toISOString(),
      });
      if (error) throw new Error(`ensure_daily_digest failed: ${error.message}`);
      return (data as string | null) ?? null;
    },

    async claimDueReminders(
      now: Date,
      batchSize: number,
      staleClaimSeconds: number,
    ): Promise<ClaimedReminder[]> {
      const { data, error } = await supabase.rpc("claim_due_reminders", {
        p_now: now.toISOString(),
        p_batch_size: batchSize,
        p_stale_claim_seconds: staleClaimSeconds,
      });
      if (error) throw new Error(`claim_due_reminders failed: ${error.message}`);
      return (data as ClaimedReminder[] | null) ?? [];
    },

    async getDailyDigestCounts(now: Date): Promise<DailyDigestCounts> {
      const { data, error } = await supabase.rpc("get_daily_digest_counts", {
        p_now: now.toISOString(),
      });
      if (error) {
        throw new Error(`get_daily_digest_counts failed: ${error.message}`);
      }
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) {
        throw new Error("get_daily_digest_counts returned no row");
      }
      return row as DailyDigestCounts;
    },

    async getOwnerPushSubscriptions(): Promise<PushSubscriptionRecord[]> {
      const { data, error } = await supabase.rpc("get_owner_push_subscriptions");
      if (error) {
        throw new Error(`get_owner_push_subscriptions failed: ${error.message}`);
      }
      return ((data as PushSubscriptionRecord[] | null) ?? []).filter((sub) =>
        supportedEndpoint(sub.endpoint),
      );
    },

    async recordPushSubscriptionResult(
      endpoint: string,
      result: PushSendResult,
      now: Date,
    ): Promise<void> {
      const { error } = await supabase.rpc("record_push_subscription_result", {
        p_endpoint: endpoint,
        p_ok: result.ok,
        p_expired: result.ok ? false : result.expired,
        p_now: now.toISOString(),
        p_error: result.ok ? null : result.error,
      });
      if (error) {
        throw new Error(
          `record_push_subscription_result failed: ${error.message}`,
        );
      }
    },

    async completeReminderClaim(input): Promise<string> {
      const { data, error } = await supabase.rpc("complete_reminder_claim", {
        p_id: input.id,
        p_claim_token: input.claimToken,
        p_outcome: input.outcome,
        p_now: input.now.toISOString(),
        p_retry_delay_seconds: input.retryDelaySeconds,
        p_max_attempts: input.maxAttempts,
        p_error: input.error ?? null,
      });
      if (error) {
        throw new Error(`complete_reminder_claim failed: ${error.message}`);
      }
      return (data as string) ?? "ignored";
    },
  };
}

export function createWebPushSender(vapid: {
  subject: string;
  publicKey: string;
  privateKey: string;
}) {
  return async function sendPush(
    subscription: PushSubscriptionRecord,
    payload: PushPayload,
    options?: PushSendOptions,
  ): Promise<PushSendResult> {
    if (!supportedEndpoint(subscription.endpoint)) {
      return {
        ok: false,
        statusCode: 0,
        expired: true,
        error: "Unsupported push endpoint",
      };
    }

    try {
      await sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: {
            p256dh: subscription.p256dh,
            auth: subscription.auth_secret,
          },
        },
        JSON.stringify(payload),
        {
          vapidDetails: vapid,
          TTL: options?.ttlSeconds ?? DEFAULT_URGENT_TTL_SECONDS,
          timeout: PUSH_TIMEOUT_MS,
        },
      );
      return { ok: true };
    } catch (err) {
      const statusCode =
        typeof err === "object" && err && "statusCode" in err
          ? Number(err.statusCode)
          : 0;
      const expired = statusCode === 404 || statusCode === 410;
      return {
        ok: false,
        statusCode,
        expired,
        error: expired
          ? `Subscription expired (HTTP ${statusCode})`
          : `Push send failed${statusCode ? ` (HTTP ${statusCode})` : ""}`,
      };
    }
  };
}

export async function handler(
  event: unknown = {},
  context?: LambdaContext,
): Promise<WorkerRunSummary> {
  void event;
  const { serviceRoleKey, privateKey } = await loadSecrets();
  const store = createSupabaseReminderStore(
    requiredEnv("SUPABASE_URL"),
    serviceRoleKey,
  );
  const sendPush = createWebPushSender({
    subject: requiredEnv("VAPID_SUBJECT"),
    publicKey: requiredEnv("NEXT_PUBLIC_VAPID_PUBLIC_KEY"),
    privateKey,
  });

  return runReminderWorker({
    store,
    sendPush,
    getRemainingTimeMs: () =>
      context?.getRemainingTimeInMillis?.() ?? Number.POSITIVE_INFINITY,
  });
}
