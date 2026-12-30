# Reminder Worker (Simplified MVP)

Cakewalk Studio serves one baker with primarily one Android device. With scheduling enabled, the worker sends the **6 PM IST daily digest** (active orders and Today-relevant tasks) and **per-order urgent reminders** using the existing `public.reminders`, `public.push_subscriptions`, and `web-push` infrastructure.

## Components

- **Additive migration:** [202612270001_reminder_worker.sql](../supabase/migrations/202612270001_reminder_worker.sql)
  - Allows `order_id IS NULL` for `daily_digest` while keeping `order_id` required for order-scoped kinds.
  - Adds the `expired` state and two columns: `claim_token uuid` and `expires_at timestamptz`.
  - Adds six `service_role`-only `security definer` RPCs (revoked from `public`, `anon`, and `authenticated`):
    - `ensure_daily_digest(p_now)`
    - `claim_due_reminders(p_now, p_batch_size, p_stale_claim_seconds)`
    - `complete_reminder_claim(p_id, p_claim_token, p_outcome, p_now, p_retry_delay_seconds, p_max_attempts, p_error)`
    - `get_daily_digest_counts(p_now)`
    - `get_owner_push_subscriptions()`
    - `record_push_subscription_result(p_endpoint, p_ok, p_expired, p_now, p_error)`
- **Core worker:** [src/lib/reminder-worker.ts](../src/lib/reminder-worker.ts)
  - Pure, dependency-injected module (`store`, `sendPush`, `now`, `getRemainingTimeMs`, `log`).
  - Defaults: batch size `10`, max attempts `3`, fixed retry delay `300s` (5 min), stale-claim recovery `120s`, push request timeout `10_000ms`, Lambda deadline safety margin `15_000ms` (10s request + 5s DB update/cleanup), TTL capped at `3600s` (urgent) / `21600s` (daily digest) and bounded by `expires_at` (next IST midnight for daily digests).
- **AWS Lambda adapter:** [src/lib/reminder-lambda.ts](../src/lib/reminder-lambda.ts)
  - Wires Supabase `service_role` RPC calls, `web-push`, `context.getRemainingTimeInMillis()`, and single-line JSON CloudWatch logs.

## Behavior & Invariants

- **Lock-screen privacy:** `urgent` payloads are generic (a prompt to open the app). `daily_digest` payloads contain integer counts only (no customer names, phone numbers, addresses, inscriptions, prices, or task titles). Empty digests are expired without sending.
- **Today task relevance:** `get_daily_digest_counts` matches `selectTodayTasks` in [src/lib/tasks.ts](../src/lib/tasks.ts) (`completed_at is null` and either `is_important` or `due_date <= today + 3 days` in `Asia/Kolkata`).
- **Atomic claiming & stale-claim recovery:** `claim_due_reminders` uses `FOR UPDATE OF r SKIP LOCKED`, assigns a fresh `claim_token`, and reclaims rows stuck in `claimed` longer than `p_stale_claim_seconds`. `complete_reminder_claim` ignores updates whose `claim_token` no longer matches.
- **Eligibility & schedule revision checks:** On every claim (including retries), order reminders are checked against `orders.status in ('confirmed','preparing','ready')`, `orders.schedule_revision = reminders.schedule_revision`, and `orders.due_date >= today (IST)`. Ineligible or rescheduled rows are `invalidated`; past-due or past-`expires_at` rows are `expired`.
- **No retry consumption without devices:** When no active push subscriptions exist (or every subscription returns HTTP 404/410), the reminder is deferred with `outcome = 'no_devices'`, leaving `attempts` unchanged.
- **Bounded fixed-interval retries:** Transient send failures increment `attempts` and become eligible for retry after a minimum of 5 minutes. On the 3rd failed attempt, the row transitions to `failed`.
- **Structured logs (no PII/secrets):** Logs are single-line JSON for CloudWatch Logs Insights containing reminder IDs, kinds, outcomes, attempt counts, and durations—never customer data, subscription endpoints, or encryption keys.

## Deferred Items & Trade-Offs

- **No per-device delivery ledger:** A reminder is marked `accepted` when at least one active device accepts it. For a single-owner, single-primary-device setup, per-device tracking adds schema and retry complexity with little practical value.
- **No digest revision tracking:** One `daily_digest` row per IST date (`daily_digest:YYYY-MM-DD`). Changes made after the 6 PM IST digest is accepted are visible inside the app on Today.
- **No heartbeat table:** Monitoring relies on structured CloudWatch logs and Lambda error/duration metrics instead of a database table updated on every tick.

## Accepted Limitations

1. **External-send race:** An order can be cancelled, completed, or rescheduled in Postgres *after* `claim_due_reminders` commits and *before/during* the outbound `web-push` HTTP request. `complete_reminder_claim` ignores stale tokens, so database state stays consistent, but an already-dispatched push cannot be recalled.
2. **Possible duplicate notifications after partial failures:** If `web-push` succeeds for a device and the Lambda times out, crashes, or fails before recording `accepted` (or succeeds on one of two devices before crashing), stale-claim recovery will reclaim and re-send the reminder.
3. **`preceding_evening` rows:** Existing `save_order` / `change_order_status` RPCs still insert `preceding_evening` rows for compatibility with existing flows. The worker does not send them separately because the 6 PM IST `daily_digest` consolidates them; past-due rows are expired automatically.

## Local preparation

Use Node 24, npm, AWS CLI v2 and SAM CLI (tested with 1.176.0). From the repository root in PowerShell run

```powershell
npm ci
npm run lint
npm run typecheck
npm test
sam validate --lint --region ap-south-1
npm run build:reminders
Get-ChildItem .aws-sam/build/Worker
node -e "if(typeof require('./.aws-sam/build/Worker/index.cjs').handler !== 'function') process.exit(1)"
```

The build uses esbuild to bundle only the adapter and its imports including the SSM client. Explicit CommonJS avoids ESM interop problems with web-push. SAM copies the prebuilt file, so its missing package.json message is expected. Check that only index.cjs is present. Always rebuild before deploying and use the built template.

## Deployment status

Day 11 verification (2026-12-30, ap-south-1): The cakewalk-reminders update reached UPDATE_COMPLETE. The reviewed change set modified only Worker (runtime and code) and Tick (target), with no replacements, deletions or IAM changes. EventBridge Scheduler reported DISABLED after deployment. CloudWatch INIT_START confirmed nodejs:24.mainline.v154 and the invocation logged its summary and REPORT. The manual invocation returned HTTP 200 with zero claims, accepted sends, retries or failures. **Phone notification delivery is still unverified.** Keep the scheduler disabled until the subscribed phone receives a test notification.

## AWS Console setup (once, administrator)

1. Confirm the target account and select **Asia Pacific (Mumbai), ap-south-1**. Check the account concurrency quota before rollout. Leave reserved concurrency off. The worker shares capacity and invocations may overlap. Verify the default EventBridge Scheduler group exists. Confirm the reminder RPCs and grants separately following [migration reconciliation](operations.md#manual-migration-and-future-cli-reconciliation) before any remote migration.
2. In **S3 → Create bucket**, create a dedicated general purpose bucket in Mumbai with Block Public Access enabled, ACLs disabled and SSE-S3 encryption. Reserve the prefix `cakewalk-reminders/` for SAM uploads.
3. In **Systems Manager → Parameter Store → Create parameter**, securely provision two Standard SecureStrings using the default aws/ssm key. Use `/cakewalk/reminders/supabase-service-role` for the server credential and `/cakewalk/reminders/vapid-private` for the signing key matching the app's public key. Keep secrets out of commands, templates and logs. Warm workers cache the pair for five minutes. Failed refreshes stop before database work and retry on the next invocation.
4. Open [infra/iam](../infra/iam) and substitute `<ACCOUNT_ID>` (12 digits) and `<ARTIFACT_BUCKET>` (bucket name only) in local copies. In **IAM → Roles → Create role → Custom trust policy**, use each trust file below. Skip managed permissions, create the exact role at the root path, then choose **Permissions → Add permissions → Create inline policy → JSON** and paste its permissions file. Save and repeat.

| Role name | Trust | Inline permissions |
| --- | --- | --- |
| cakewalk-reminder-runtime | [Lambda](../infra/iam/runtime-trust.json) | [Log writes and two parameters](../infra/iam/runtime.json) |
| cakewalk-reminder-scheduler | [Scheduler in this account and default group](../infra/iam/scheduler-trust.json) | [Invoke worker](../infra/iam/scheduler.json) |
| cakewalk-reminder-cloudformation | [CloudFormation](../infra/iam/cloudformation-trust.json) | [Stack resources and scoped PassRole](../infra/iam/cloudformation.json) |

5. In **IAM / User groups**, open the existing deployment group and confirm the developer IAM user belongs to it. Check the group permissions against [developer.json](../infra/iam/developer.json). Verify the user inherits or holds the AWS managed policy [SignInLocalDevelopmentAccess](https://docs.aws.amazon.com/cli/latest/userguide/cli-configure-sign-in.html) for browser login.

During deployment we manually granted the CloudFormation service role `cloudformation:CreateChangeSet` on the Mumbai SAM transform. [cloudformation.json](../infra/iam/cloudformation.json) now includes that grant. Keep it on both the group and service role when updating policies.

The developer can upload artifacts, review and execute the named stack's change sets, invoke the worker, check schedule state and read worker logs. Only the CloudFormation role passes the two fixed execution roles, each to its own service. All roles are managed outside the stack. The service role needs regional log group discovery for CloudFormation. Developer access to publish code effectively grants access to worker data. Keep unrelated permissions off these roles. The service policy omits PutFunctionConcurrency, so enabling reservations later requires an administrator review and quota increase.

## Sign in from PowerShell

Use AWS CLI v2 with `aws login` support. Use the existing local profile name in place of `cakewalk-reminders` if different. Sign in through the browser with the deployment IAM user and verify the account before proceeding. Replace `<ACCOUNT_ID>` locally.

```powershell
$env:AWS_PROFILE = 'cakewalk-reminders'
$env:AWS_DEFAULT_REGION = 'ap-south-1'
aws login --profile $env:AWS_PROFILE
$account = aws sts get-caller-identity --query Account --output text
if ($LASTEXITCODE -ne 0 -or $account -ne '<ACCOUNT_ID>') { throw 'Check account and profile' }
```

## Future releases

For a code or configuration update, rebuild locally, substitute the artifact bucket and run the following in the same session. Skip this section for phone verification on the deployed stack.

```powershell
$bucket = '<ARTIFACT_BUCKET>'
$supabaseUrl = Read-Host 'Supabase project URL'
$publicKey = Read-Host 'Existing public VAPID key'
$subject = Read-Host 'VAPID subject including mailto: or https:'
function Publish-Worker {
  param([Parameter(Mandatory)][ValidateSet('DISABLED','ENABLED')][string]$State)
  sam deploy --template-file .aws-sam/build/template.yaml --stack-name cakewalk-reminders --region ap-south-1 --s3-bucket $bucket --s3-prefix cakewalk-reminders --role-arn "arn:aws:iam::${account}:role/cakewalk-reminder-cloudformation" --confirm-changeset --parameter-overrides "SupabaseUrl=$supabaseUrl" "VapidPublicKey=$publicKey" "VapidSubject=$subject" "ScheduleState=$State" "ReserveConcurrency=false"
}
Publish-Worker DISABLED
```

Review the proposed function, log group and schedule at the SAM prompt, confirm and wait for stack completion.

## Web Push setup

Generate VAPID keys locally:

```powershell
npm run push:keys
```

Copy the output values into `.env.local` as `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`; set `VAPID_SUBJECT` to a valid owner-approved contact URI. Restart the app. Preserve the same key pair across deployments to keep subscriptions valid. The test payload has no customer data. Permissions and accepted sends are visible in Settings. Only the opted-in owner's subscribed devices can be targeted by the test API.

The Android phone must access the app on HTTPS (localhost is suitable only for local browser tests). Deploy the synthetic workspace to an approved HTTPS environment and configure its environment variables. Never expose real orders while testing.

1. On the Android phone, sign in through Chrome. Open Settings and enable notifications. Grant the browser permission and register the subscription. Optionally install the PWA from the Chrome menu.
2. Close the app and lock the screen. Sign in on a second device on the same HTTPS instance; open Settings, refresh the page and find the registered phone.
3. Tap **Send test to device** on the second device. Record provider acceptance or failure, whether the phone actually displayed the notification, timing, and whether the owner noticed it. Repeat under normal battery settings, temporarily disconnected internet and changed notification permissions.
4. Tap the test notification and verify that Today opens (sign-in is required if the session expired). The service worker does not cache private data.

### Device test record (pending)

| Scenario | Provider response | Observed phone display | Owner noticed | Notes |
|---|---|---|---|---|
| Locked screen, app closed | Pending | Pending | Pending | Actual owner device required |
| Connectivity interruption | Pending | Pending | Pending | Actual owner device required |
| Permission blocked or revoked | Pending | Pending | Pending | Actual owner device required |

Successful provider acceptance is recorded as acceptance only. The device test is a mandatory gate before relying on notifications. For expired browser subscriptions, use Disable then Enable to register again. If Android rejects permission, enable notifications through browser/OS settings and retry. See [manual phone verification](#manual-phone-verification) for the worker test.

## Manual phone verification

Run the schedule query first and verify DISABLED before invoking. Manual invocation processes real due work. Use an isolated synthetic dataset and subscribed Android device.

```powershell
aws scheduler get-schedule --region ap-south-1 --group-name default --name cakewalk-reminders --query '[State,ScheduleExpression]'
aws lambda invoke --region ap-south-1 --function-name cakewalk-reminder-worker --payload '{}' --cli-binary-format raw-in-base64-out .aws-sam/result.json
Get-Content .aws-sam/result.json
aws logs tail /aws/lambda/cakewalk-reminder-worker --region ap-south-1 --since 15m
```

Check for FunctionError even on HTTP 200. Confirm the summary, database outcomes, generic notification and no duplicate on repeat. Only after confirming receipt on the phone, load the settings and function from Future releases, then run `Publish-Worker ENABLED`, confirm the change set, repeat the schedule query and observe two 10-minute ticks. Use the intended state explicitly on every update.

## Timing and monitoring

- The enabled schedule polls every 10 minutes. The 6 PM IST daily digest becomes eligible at 18:00 Asia/Kolkata and runs on the first successful eligible poll. The schedule phase can fall between clock boundaries. A transient failure retains the five-minute minimum retry delay (300 seconds). Normally the next poll retries about ten minutes later. Scheduler delivery and Lambda async retries operate independently.
- Expect **144 scheduled invocations per day** and **4,320 per 30-day month** when continuously enabled. At 256 MB and 30 seconds each that is up to 32,400 GB-seconds before retries or manual runs. Budget for actual duration, requests, logs, artifacts, outbound traffic and Supabase usage.
- Use the log command above for failed sends and no_devices outcomes. Logs expire after seven days. With monitoring access check CloudWatch Lambda Invocations, Errors, Throttles and Duration against 30 seconds, plus Scheduler TargetErrorCount and TargetErrorThrottledCount. Check shared account concurrency if throttled.

## Rollback and cleanup

Run `Publish-Worker DISABLED`, confirm and verify state. Check queued invocations and outstanding claims. Rebuild a known good compatible revision, deploy disabled and repeat verification. For removal, an administrator deletes cakewalk-reminders in the Mumbai CloudFormation console after reviewing log loss. Verify deletion, clear the dedicated artifact prefix and retire the external roles, group permissions, parameters and bucket only after checking other consumers. Preserve shared application keys and database records.
