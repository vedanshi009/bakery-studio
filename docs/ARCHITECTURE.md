# Cakewalk Studio architecture

Cakewalk Studio serves one owner at Cakewalk. The web app and reminder worker share PostgreSQL. Closing the browser stops interactive work but leaves the reminder queue in the database. The worker is deployed with its schedule disabled.

## System boundaries

| Component | Responsibility |
| --- | --- |
| Browser | Renders the responsive workspace, records microphone input, keeps local drafts and registers Web Push subscriptions. The service worker displays notifications and opens Today. |
| Next.js App Router | Server components load private data. Server actions validate edits and voice input. The [push route](../src/app/api/push/route.ts) handles subscriptions and test sends. |
| Supabase | Auth identifies the user. PostgreSQL enforces permissions, stores the order and payment ledgers and coordinates scheduled work. Storage has a private bucket for cake references. |
| Gemini | Receives submitted audio and returns a transcript and structured proposals. It has no database credentials or write path. |
| EventBridge Scheduler and Lambda | When enabled, the scheduler invokes the worker every ten minutes. Lambda uses restricted database functions to claim work and sends Web Push independently of the web server. |

## Data model and write boundaries

A customer can have many orders. Each order has multiple cake items, each with its own checklist. Tasks are independent records with optional dates. The [migrations](../supabase/migrations) define the schema, policies and database functions.

- **Orders.** The [save action](../src/app/actions.ts) sends the aggregate to `save_order`. The transaction reconciles child rows and updates reminder scheduling. A row revision detects stale edits. A separate schedule revision means a change to cake notes can leave the existing deadline intact.
- **Fulfillment.** `change_order_status` locks the order and records a status event with a request ID. A repeat of the same transition can return its committed revision. Done and Cancel affect pending reminders without changing receipts. See [lifecycle details](day7-order-lifecycle.md).
- **Payments.** Receipts belong to orders. A correction points to the receipt it supersedes. The security-invoker payment view totals current receipts and keeps an unknown cake price distinct from zero. Integer paise avoid rounding errors. A payment revision protects full-balance submissions when another device records a receipt.
- **Recovery.** The browser retains unsaved order drafts and pending receipt attempts locally. A retry can reuse the receipt request ID after a lost response. Browser storage helps on the same device but cannot synchronize unsaved work across devices. See [recovery procedures](operations.md#payments-and-recovery).

## Voice notes

The browser requests a stop after 60 seconds. The [voice action](../src/app/voice-actions.ts) checks the owner session, declared MIME type and 2 MiB limit before calling the [Gemini audio adapter](../src/lib/gemini-audio-provider.ts). The adapter sends Base64 audio in a single request with a 30-second default timeout.

[Zod validation](../src/lib/voice-capture.ts) requires a transcript and one to five typed order or task proposals. The owner reviews each proposal and saves through the ordinary order or task workflow. The model can mishear a price or attach a date to the wrong request even when the structure is valid. Editable review and manual entry are the safeguards. Direct extraction keeps the request path short but sends the audio to an external provider. See the [provider decision](voice-capture.md).

## Reminder delivery

PostgreSQL tracks reminders separately from device subscriptions. The worker creates a daily digest for the 6 PM India-time review and handles urgent orders separately. The digest covers the preceding-evening review so the worker skips separate preceding-evening sends.

1. The claim function checks eligibility and schedule revision, locks available rows with `SKIP LOCKED` and assigns claim tokens. A later run can recover a stale claim.
2. The [worker](../src/lib/reminder-worker.ts) sends generic alerts or counts to subscribed devices. It limits retries, respects expiry and stops starting sends near the Lambda deadline.
3. Completion requires the current token. This prevents a late worker from overwriting a newer claim. A successful network send followed by a crash can still produce a duplicate. Provider acceptance cannot prove the phone displayed the notification.

The queue doubles as the retry record. This keeps coordination in PostgreSQL but limits visibility into individual device outcomes. The [worker runbook](reminder-worker.md) covers deployment, device checks and recovery.

## Access and trust

[Owner authorization](../src/lib/supabase.ts) validates the Supabase user and checks the designated owner row. The [Next.js proxy](../src/proxy.ts) refreshes cookies. Database grants, row-level security and owner checks in privileged functions enforce access even when a request bypasses the UI. The single-owner model shares one set of business records. Adding more bakers would require a separate tenancy design.

The app uses the publishable Supabase key with the signed-in session. The worker obtains its service credential and push signing key from AWS Systems Manager Parameter Store. Its six reminder functions are restricted to the service role among API roles. Both send paths validate [push endpoints](../src/lib/push.ts) against known HTTPS hosts before making outbound requests. The [service worker](../public/sw.js) handles push and notification clicks without caching private pages.
