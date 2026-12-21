# Bakery Studio

Mobile-first private order workspace for a single home baker. This phase uses synthetic data exclusively. The revised [PRD](Bakery_PRD.md) and [implementation plan](IMPLEMENTATION_PLAN.md) describe the approved scope and remaining milestones.

## Current phase

M1 includes sign-in, private Today/order list, reusable customer search, create/edit/confirm, multi-cake orders, preparation requirements and per-cake prepared checkboxes, pending prices, pickup/delivery with editable ₹100 default, completion/cancellation, local draft recovery and separate order-level reminder records. Settings contains a Web Push proof of concept including remote test sending to a subscribed phone. The scheduled delivery worker, real-device receipt verification, private reference upload UI, rate editor, storefront and production voice integration remain future work.

## Local setup

Requirements: Node.js 22+ and npm. Docker is optional for a full local Supabase stack. The embedded migration tests require only npm and Node.

```powershell
npm ci
Copy-Item .env.example .env.local
```

Create a dedicated synthetic-data Supabase project, or use Supabase CLI with Docker on a suitable machine. For a hosted synthetic project, run [the core migration](supabase/migrations/202612200001_core.sql) once in its SQL Editor. For local development with the CLI installed, run `supabase start` from this directory to apply the local configuration, migration and seed. The CLI prints the local project URL, publishable key and Studio URL; use those instead of hosted credentials. Use a dedicated isolated synthetic project for this phase.

1. In Supabase Authentication, create a synthetic test owner login (email/password). Disable new user signups. Copy the account's UUID from the Users page.
2. Run the following in the SQL Editor with that UUID. Only one owner account may be provisioned.

```sql
insert into public.owner_account (user_id)
values ('YOUR-TEST-OWNER-UUID');
```

3. Optionally run [supabase/seed.sql](supabase/seed.sql) in the test project. It inserts fictional customer placeholders and date-relative orders, including a multi-cake delivery with pending price and an unread inquiry.
4. Populate `.env.local` with the project's URL and publishable key. These are the only Supabase credentials required by this app. Keep account credentials and VAPID private key out of source control.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://your-test-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

```powershell
npm run dev
```

Open `http://localhost:3000/login`. Sign in with the synthetic owner account. Without configured Supabase, the login page displays a setup notice and studio pages redirect to sign-in.

### Tests

```powershell
npm run lint
npm run typecheck
npm test
npm run build
npm run test:e2e
```

If Playwright's managed server cleanup stalls on Windows, start the built app in one terminal with `npm run start -- --hostname 127.0.0.1 --port 3100`; in a second PowerShell terminal set `$env:E2E_REUSE_SERVER='1'` and run `npm run test:e2e`. Stop the first terminal's app after the tests. This was the successfully completed browser test path in the initial Windows workspace.

Vitest runs deterministic rules and the actual SQL migration using PGlite, with a minimal test model of Supabase's auth/storage schemas and roles. This validates PostgreSQL transactions, relationships and access policies without Docker. It also exercises the notification and click handlers in the service worker against simulated APIs. Hosted Supabase testing remains a separate gate. Playwright runs against the production build in installed Chrome to check mobile layout, login redirects, manifest/worker resources, unauthenticated push rejection and service-worker activation with granted browser permission. To run the optional authenticated synthetic workflow, configure `.env.local` from the dedicated test project and set `E2E_OWNER_EMAIL` and `E2E_OWNER_PASSWORD` in your shell for the test account. The test creates synthetic data and attempts to close its test order. Never use a real owner account that contains live orders for these tests.

### Verification results for M1

| Check | Result |
|---|---|
| ESLint | Passed, zero errors or warnings |
| TypeScript | Passed |
| Next.js production build | Passed |
| Vitest | 15 passed across 3 test files (domain rules, embedded PostgreSQL and service worker handlers) |
| Playwright | 3 passed; 1 authenticated workflow skipped because no dedicated Supabase credentials were provided |
| Actual Android lock-screen delivery | Pending owner phone and HTTPS test instance |

An attempted Chrome DevTools push simulation in the headless desktop browser did not produce an observable displayed notification. The final tests verify the service worker's handler and browser activation separately. End-to-end provider/phone delivery remains unverified until the physical test below.

## Android notification proof of concept

Generate VAPID keys locally:

```powershell
npm run push:keys
```

Copy the output values into `.env.local` as `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`; set `VAPID_SUBJECT` to a valid owner-approved contact URI. Restart the app. Preserve the same key pair across deployments to keep subscriptions valid. The test payload has no customer data. Permissions and accepted sends are visible in Settings. Only the opted-in owner's subscribed devices can be targeted by the test API.

The Android phone must access the app on HTTPS (localhost is suitable only for local browser tests). Deploy the synthetic workspace to an approved HTTPS environment and configure its environment variables. Never expose real orders while testing.

1. On the Android phone, sign in through Chrome. Open Settings and enable notifications. Grant the browser permission and register the subscription. Optionally install the PWA from the Chrome menu.
2. Close the app and lock the screen. Sign in on a second device on the same HTTPS instance; open Settings, refresh the page and find the registered phone.
3. Tap **Send test to device** on the second device. Record provider acceptance or failure, whether the phone actually displayed the notification, timing, and whether the owner noticed it. Repeat under normal battery settings, temporarily disconnected internet and changed notification permissions.
4. Tap the test notification and verify that Today opens (sign-in is required if the session expired). The service worker does not cache private data. M2 adds automatic dispatch and retry/acknowledgement; current scheduled records are pending until that worker is implemented.

### Device test record (pending)

| Scenario | Provider response | Observed phone display | Owner noticed | Notes |
|---|---|---|---|---|
| Locked screen, app closed | Pending | Pending | Pending | Actual owner device required |
| Connectivity interruption | Pending | Pending | Pending | Actual owner device required |
| Permission blocked or revoked | Pending | Pending | Pending | Actual owner device required |

Successful provider acceptance is recorded as acceptance only. The device test is a mandatory gate before relying on notifications. For expired browser subscriptions, use Disable then Enable to register again. If Android rejects permission, enable notifications through browser/OS settings and retry. See the [worker design and costs](IMPLEMENTATION_PLAN.md#notification-design-and-verification).

## Data protection and recovery

Private tables use RLS and explicit grants. The single `owner_account` row identifies the only authenticated owner. Client roles cannot directly mutate operational records; `save_order` validates ownership, row revision, status, stable child IDs and related reminder changes in one transaction. Store amounts in integer paise and fulfillment schedule in Asia/Kolkata. Uploaded reference bucket is private with owner-only policies and image MIME/size limits. M1 supplies the attachment relation and bucket; secure upload and cleanup UI are scheduled for M3.

The editor persists unsaved form input in browser local storage keyed by owner and order. It clearly labels local drafts, offers restoration after closure, and clears them after a confirmed successful save. Stale drafts can be reviewed before discarding. A revision conflict prompts reopening. Sign-out clears this owner's local drafts after confirmation. Use the owner's personal device; browser storage is local and recovery across devices requires the server record. No offline synchronization or service-worker customer data cache exists. A pending draft can contain customer data on the device, so use synthetic data until retention and access procedures are approved.

### Backup and account recovery before pilot

1. Keep the Supabase project under the bakery owner's controlled admin account, with a verified recovery email and MFA for the admin account. Store credentials in a password manager. The pre-provisioned app account can be reset through the Supabase Auth dashboard or configured password-recovery flow, then sign in again. Verify `owner_account.user_id` references the intended Auth account. If an account must be replaced, change that singleton row through a verified admin session, revoke the old user's sessions and deactivate old push subscriptions. Never open signup to recover access.
2. Verify the selected provider plan's automatic database backup schedule and retention. For a synthetic recovery drill, create a fresh isolated project and restore a database export using the provider's documented process. Verify customers, orders, every cake/requirement, saved prices and reminder history. Export private Storage objects separately; a database backup alone does not reconstruct their file bytes. Verify restored objects and attachment paths. [Supabase backups](https://supabase.com/docs/guides/platform/backups)
3. Check permissions and make owner login/recovery and notification re-registration work after restore. Disable or hold the reminder worker while restoring, validate active order schedules against the actual time, then enable it only on the intended environment to avoid duplicate notifications. Document the recovery time with synthetic data. Approve data retention and backup access before any real customer data.

## Decisions and limitations

- Timezone Asia/Kolkata and 6 PM preceding evening are confirmed. Pickup is the default for manual entry; delivery adds ₹100, editable. Unknown delivery address or time can remain pending. Prices remain nullable and can be overridden per cake.
- Reuse customers through explicit selection. Phone numbers can be shared, so no forced unique constraint. Existing customer contact editing and duplicate merge are deferred. The first milestone does not include catalog rate editing; cake prices are manually entered and stored independently.
- A single action saves the order and its child records. Ready/completed requires all cakes prepared. Outstanding checklist requirements are still visible independently. The app supports local draft recovery but cannot guarantee recovery if device browser storage itself is erased.
- No connected Supabase project, HTTPS deployment or actual Android device was supplied during the initial workspace implementation. Embedded DB tests exercise migration SQL. Hosted auth/Storage and phone delivery remain verification gates. No paid resources were provisioned.
- The prominent voice entry area identifies the upcoming feasibility prototype. Voice recording/transcription and AI extraction are deferred to M2/M6. Customer storefront and actual inquiry notification are M4; seeded inquiries demonstrate unread/reviewed states now.
- Current workspace began without a git repository. Project source and migration files are ready for version control. No external repository or deployment was created.

See [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for the next milestones, voice test cases, cost estimates, full reminder worker strategy and pilot gates.
