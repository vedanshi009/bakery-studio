> **Superseded: Cakewalk Studio.** This is the original milestone plan. Its estimates, gates and proposed architecture are historical. See the [current requirements](../../Bakery_PRD.md) and [architecture](../ARCHITECTURE.md).

# Bakery Studio implementation plan

Approved scope, December 20, 2026. See [Bakery_PRD.md](../../Bakery_PRD.md) v0.3 for product requirements. This plan supersedes the initial single-cake model and milestone ordering.

## Architecture and relationships

One Next.js App Router application, TypeScript, Tailwind CSS, Supabase Auth/Postgres/Storage, and an opt-in installable PWA. The application uses server components for private reads, server actions for validated writes, and one owner-authorized database RPC for the order aggregate. Supabase Cron will invoke a single protected reminder worker during M2. No external AI service is enabled in M1.

```mermaid
erDiagram
    CUSTOMER ||--o{ ORDER : places
    ORDER ||--o{ CAKE_ITEM : contains
    CAKE_ITEM ||--o{ CHECKLIST_ITEM : requires
    CAKE_ITEM ||--o{ CAKE_REFERENCE : has
    ORDER ||--o{ REMINDER : schedules
    OWNER_ACCOUNT ||--o{ PUSH_SUBSCRIPTION : registers
```

### Schema and invariants

| Entity | Key fields and constraints |
|---|---|
| Owner account | Single pre-provisioned Supabase Auth ID. Client signup disabled. |
| Customer | Name, phone, generated digits-only searchable phone. Reuse by explicit owner selection. Shared phone numbers permitted. |
| Order | UUID, nullable customer for drafts, source, lifecycle status, requested/confirmed date, optional fulfillment time, occasion, pickup/delivery, separate fee and address, inquiry review timestamp, raw transcript, revision, schedule revision, last request ID. Confirmed/preparing/ready/completed require customer and explicit date. |
| Cake item | UUID, order FK, position, flavour, weight, design, exact inscription, notes, optional tier, price snapshot, nullable agreed price in integer paise, prepared flag. |
| Checklist item | Stable UUID, cake FK, position, category, label, checked state, owner note. Reconcile edits by ID rather than creating a replacement row. |
| Cake reference | UUID, cake FK, unique private storage object path. Multiple images per cake. Private bucket limits type and size. Upload UI and object reconciliation follow in M3. |
| Rate card | Unique weight and tier, nullable agreed price lives on cake, active and approved-for-public flags. Existing cake amounts are independent of catalog changes. Rate editor follows in M3. |
| Reminder | Order FK, schedule revision, unique idempotency key, scheduled instant, kind, state, attempts, retry/claim time, provider acceptance, acknowledgement and error. One primary reminder per order schedule revision. |
| Push subscription | Owner FK, endpoint, encryption keys, active flag, latest provider acceptance/error. Owner-only. |

M1 treats 18:00 and Asia/Kolkata as confirmed constants. Gallery and editable bakery settings are added with the relevant milestone. No payment fields.

Server validation uses Zod; database constraints and `save_order` enforce relationships, allowed transitions, prepared-cake prerequisites, pickup's zero delivery fee, price precision and explicit confirmation date. Only the owner can execute the mutation RPC. RLS and explicit grants protect table reads and private Storage. Browser clients have no direct order/customer/checklist write privileges.

Save commands have stable IDs and a revision. The database locks the order row, checks the last successful request ID, rejects a stale revision, reconciles each cake/checklist, invalidates obsolete reminders, and creates the new schedule in a single transaction. A failed transaction rolls back the customer, cakes and reminder mutations together. A changed note or price preserves the current schedule. Changing an active order's date or time schedules a new revision. A failed or claimed old reminder is invalidated as well as a pending one.

Store a real agreed amount of zero as zero. An unknown amount is null. The subtotal and total remain **Price pending** until all cake prices are known. Delivery defaults to 10,000 paise (₹100) with an editable override; pickup always has zero fee. Delivery address may remain pending during confirmation. The order can still be confirmed on the agreed date.

Open states are draft, inquiry, confirmed, preparing and ready. Confirmation is explicit. Ready and completed require every cake to be prepared. Prepared cakes and checked requirements are separate. Overall completion means pickup/delivery has happened. Completion and cancellation close the order and stop pending reminders; inquiry review records the review timestamp independently. Owner may cancel any open order. Date-only orders become overdue on the following calendar day; orders with a time become overdue after that local time.

## Mobile interface and routes

Today is the starting screen. Use chronological groups for overdue, today, tomorrow, upcoming and unread inquiries, with urgent same-day confirmations first inside today's group. Show customer name, date, pickup/delivery, prices, cake summaries and open requirements, with a direct link to order details. The warm, muted visual style and large touch controls are designed for Android phone widths. M1 navigation is Today, Orders, New order, Settings; add Gallery when the owner publishing tools exist.

New order has customer search, a visible space for the planned voice capture workflow, order/fulfillment fields, repeatable per-cake sections and a total. The owner can save a draft or explicitly confirm. The original transcript is a private field for the later voice feature. The manual flow remains available throughout.

| Route | Milestone |
|---|---|
| `/`, `/login` | M1 private entry and sign-in. Root redirects to studio until storefront exists. |
| `/studio` | M1 Today agenda |
| `/studio/orders`, `/studio/orders/new`, `/studio/orders/[id]` | M1 search, manual create/edit, review/confirm, preparation, pickup/delivery, completion and cancellation |
| `/studio/settings` | M1 reminder records, PWA registration and remote test notification |
| `POST /api/push` | M1 server-authorized register/test/disable device |
| `/studio/reminders`, `/studio/rates`, `/studio/gallery` | M2/M3/M4 full delivery history, rate editor, owner publishing |
| `/`, `/gallery`, `/pricing`, `/inquire`, `/privacy` | M4 public storefront and controlled intake |

## Notification design and verification

### M1 scope

The migration produces one pending order-level primary reminder at 6 PM IST on the preceding evening. If that instant has passed (including same-day and past-due confirmations), the reminder is due immediately. Rescheduling invalidates the old schedule and completion/cancellation stops pending alerts. The current PWA prototype can obtain permission, create an encrypted browser subscription and send a generic test to that device from another signed-in browser. It records provider acceptance or failure on the device subscription. Settings explicitly shows that the automatic worker is pending. A browser subscription, provider acceptance, visible device notification and owner acknowledgement represent distinct events.

The physical test uses a dedicated synthetic project exposed via HTTPS. Register the Android phone, close the app and lock the screen with normal battery settings, then trigger a test from another signed-in browser. Record timestamp, provider outcome, actual display, delay, whether the owner noticed it, browser/device and permission state. Repeat after reboot/network interruption and permission changes. Actual receipt must be observed by the owner. If this fails, evaluate an owner-approved calendar alert with reschedules/cancellations, or a paid SMS service after consent and a cost review.

### M2 worker implementation and reliability gate

- Supabase Cron triggers a secret-authenticated worker once per minute, including when the app is closed. Keep one endpoint small and bounded. Persist its last successful run and expose overdue unsent reminders and worker health in Settings. Monitor scheduler history and fail visibly if no run succeeds within a defined threshold (proposed five minutes).
- Claim a bounded batch of due `pending`/retryable `failed` rows in one transaction with `FOR UPDATE SKIP LOCKED`, set `claimed_at`, increment attempt count, and record a lease. Use `scheduled_at <= now()` and `next_attempt_at <= now()`. Recover expired claims after a bounded lease and distinguish an uncertain outcome after a crash.
- Before sending, verify active order status, current schedule revision, and active subscription. Send one notification per order with cake count and relevant preparation summary, keeping lock-screen content discreet. If the order has multiple cakes, combine them in the payload rather than fan out by cake. A stale or closed order invalidates the claim. An already accepted notification cannot be recalled; clicking it always loads current Today data.
- Use the database unique key, atomic claim, stable push topic/tag, and provider idempotency where offered. Web Push cannot guarantee exactly-once receipt after a crash between send and recording acceptance. Prefer a visible duplicate or explicit uncertain outcome over silently dropping a due order. No evidence of delivery may be fabricated.
- Log provider responses without private payloads or endpoint secrets. Retry transient network errors, 429 and 5xx with exponential backoff and jitter (proposed 1, 5, 15 minutes, then manual attention). Deactivate 404/410 subscriptions, expose permission/subscription failures, and prompt the owner to re-enable or choose fallback. Check the current order schedule before each retry. A failed alert remains in-app until handled.
- Record acknowledgement separately from acceptance. When service-worker device display telemetry is available, log it separately; the owner acknowledgement remains explicit. Review failed notifications without marking any order complete. Keep optional day-of and pickup reminders off by default. Add unread storefront inquiry creation and associated notification in the same transaction in M4.

### Costs and service constraints (estimates)

Provider prices checked December 20, 2026. Provider billing is published in USD and bakery prices are in INR. No accounts, paid subscriptions or AI credentials were created in this phase.

| Service | Estimate / constraint |
|---|---|
| Local synthetic development | No recurring provider charge; npm packages and PGlite tests run locally. |
| Vercel | Hobby is limited to personal/non-commercial use. For a real bakery, budget Pro from $20/month for one deploying seat, plus possible usage and taxes. [Plans](https://vercel.com/pricing) · [Terms](https://vercel.com/legal/terms) |
| Supabase | Free synthetic experiment: 500 MB database, 1 GB storage and 5 GB uncached egress; inactivity can pause the project and automatic backups are absent. Pro starts at $25/month for one project with 8 GB disk, 100 GB file storage, 250 GB uncached egress, 7-day daily backups. Budget Pro for reliable live operation. [Pricing](https://supabase.com/pricing) |
| Scheduled worker | Cron once/minute is about 43,200 invocations per 30-day month if each run invokes an Edge Function. Published Edge Function quotas are 500k Free and 2M Pro per month. Current limits include 150s Free / 400s Pro wall time, 256 MB memory, 2s CPU; use a bounded batch. [Cron](https://supabase.com/docs/guides/cron) · [Function pricing](https://supabase.com/docs/guides/functions/pricing) · [Limits](https://supabase.com/docs/guides/functions/limits) |
| Web Push | Browser push protocol with VAPID keys; expected incremental notification-provider charge $0 for the prototype apart from existing compute/egress. Confirm chosen browser support and backend operating limits. Paid SMS or WhatsApp requires separate provider/volume quote and approval. [Push API](https://developer.mozilla.org/en-US/docs/Web/API/Push_API) |
| Future speech to text | Illustrative candidate GPT-Transcribe $0.0045/minute; 100 one-minute synthetic recordings ≈ $0.45. Confirm language accuracy and current model availability. [Model pricing](https://developers.openai.com/api/docs/models/gpt-transcribe) |
| Future extraction | Illustrative GPT-6.1 Terra published $1/M input and $5/M output. 100 drafts at 2,000 input plus 800 billable output tokens each ≈ $0.60; transcription plus extraction ≈ $1.05 per 100 one-minute drafts, varying with retry/token usage. [Model pricing](https://developers.openai.com/api/docs/models/gpt-6.1-terra) |

Commercial managed-host/database starting budget is approximately $45/month plus taxes, domain and usage. Before payment, confirm preferred hosting, spending cap, backup retention, commercial terms, regional availability and the owner's budget. Free plans are useful for isolated synthetic testing. The production voice provider is undecided; verify terms, data retention and regional processing before sending real recordings. No customer data should be sent during synthetic feasibility testing.

## Phased tasks and acceptance gates

| Milestone | Scope | Gate |
|---|---|---|
| M0 – workflow/design | Confirm model, relative-date rules, mobile sketch, costs and data boundary from PRD. Owner review with 5–10 synthetic orders when available. | Owner feedback on Today/order entry; no real data. |
| M1 – private vertical slice + push feasibility | Initialize app, auth and RLS, migrations, reusable customers, multi-cake order create/edit/confirm, requirements, preparation/fulfillment states, prices/delivery, Today and local-draft recovery, manual Web Push test. | Lint/typecheck/build, deterministic tests and database policy tests. Authenticated hosted-project smoke test and Android receipt check once owner device/project available. |
| M2 – notification delivery + voice feasibility | Verify PWA feasibility; implement production scheduler/worker, logs, retries, acknowledgement, subscription/fallback handling. Record synthetic Hindi/English/Hinglish summaries, evaluate transcription and draft extraction, place voice control prominently. | Phone closed/locked receipt and failure/reschedule tests; compare manual vs voice vs Notes entry time. |
| M3 – complete private workflow | Private reference photo upload/view/delete, editable rate card and snapshots, additional customer management, preparation overview, CSV export if valuable, full recovery drill. | Complete owner use with synthetic orders; no data loss. |
| M4 – storefront | Approved gallery uploads/publication, pricing, inquiry intake, private optional reference upload, unread inquiry notification, call/WhatsApp, privacy notice. | Owner approval, accessibility, rate limits, public/owner isolation and no auto-confirmation. |
| M5 – deployment/pilot | Commercial-capable plan approved, recovery/backup and actual owner device end-to-end, private pilot then storefront. | All P0 gates plus 1-week owner pilot with explicit approval to use real data. |
| M6 – voice integration | Integrate evaluated provider, structured response validation, multiple cakes, review, raw transcript and retention controls. | Measured accuracy and speed with owner feedback; explicit confirmation mandatory. |

### Voice feasibility cases (synthetic)

- “कल शाम पाँच बजे रिया के लिए आधा किलो चॉकलेट केक, पिंक फ्लावर चाहिए, आठ सौ रुपये, Happy Birthday Riya लिखना है।” Expect one cake, exact inscription, explicit local calendar date, 17:00, ₹800, pending fulfillment if unknown.
- “Saturday ko do cakes delivery, ek chocolate half kg pink flowers, doosra one kg vanilla, name Happy Birthday Aarav. Price abhi decide nahi hua.” Expect two items, delivery, default editable ₹100 fee, unresolved date if Saturday is ambiguous, both prices pending, exact supplied inscription associated only where clear.
- “For Sample Meera tomorrow, two cakes: chocolate one kilo ₹1,200 and vanilla half kilo, no fondant. Deliver to sample address, time not decided.” Separate prices and requirements; pending second price, time blank.
- Conflicting “Friday, sorry Saturday” or “same as last time” should highlight a question and preserve the transcript, without assuming the answer.

Time manual typing, Notes, and voice plus owner review for each case. Track omitted requirements, pricing/date errors, ambiguous details caught, corrections and task completion. Record owner speech only with consent, use synthetic content, discard audio after processing by default. Validate extraction with the same order schema; deterministic logic handles confirmation, totals, date resolution and reminder scheduling. No production AI integration in M1.

## Test plan

Unit tests: required confirmation date, exact local date/time boundaries, pending/zero prices, delivery fee override, status and preparation separation, unread inquiries, urgent and evening schedules. Embedded PostgreSQL migration tests: relational integrity, RLS/grants, atomic rollback, duplicate command retry, stale revision, two cakes per order, reused customer, stable requirement editing, price independence, rescheduling and closure. Browser tests: private redirects and PWA resources; authenticated new/edit/confirm, local draft recovery and persistence using isolated synthetic Supabase credentials. Physical gate: actual locked Android delivery, permission denial/expiry and network restoration; M2 reliable automatic dispatch and alert acknowledgement. Before public launch, test inquiry rate-limiting, publication isolation, controlled uploads and accessibility. Use owner-approved genuine photos only after the synthetic phase.
