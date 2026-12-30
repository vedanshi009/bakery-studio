# Cakewalk

Mobile-first private order workspace for a single home baker. Cakewalk uses bottom navigation and stacked forms on Android-sized screens, and a persistent sidebar, multi-column agenda, order list and preparation forms on wider desktops. Both layouts use the same components, routes, owner session and database. This phase uses synthetic data exclusively. The revised [PRD](Bakery_PRD.md) and [implementation plan](IMPLEMENTATION_PLAN.md) describe the approved scope and remaining milestones.

## Current phase

M1 includes sign-in, private Today/order list, reusable customer search, create/edit/confirm, multi-cake orders, preparation requirements and per-cake prepared checkboxes, pending prices, pickup/delivery with editable ₹100 default, completion/cancellation, local draft recovery and separate order-level reminder records. Settings contains a Web Push proof of concept including remote test sending to a subscribed phone. Voice capture uses Gemini on the server. Set GEMINI_API_KEY for voice extraction and omit GEMINI_MODEL to use the default model. The [reminder worker](docs/reminder-worker.md) defaults to a disabled schedule. Real-device receipt verification, private reference upload UI, rate editor and storefront remain future work.

### Manual payment tracking

Open a saved order's Payments section to record full or partial receipts, optionally selecting Cash, GPay/UPI or Other and the actual payment date (Asia/Kolkata). Use the full-balance button for a final payment. Corrections require a reason and create a new receipt version; a zero-amount correction voids a receipt while retaining its history. Payment records are independent of order status and can be recorded after fulfillment. Overpayments appear as credit, and price edits never rewrite receipts.

The per-order “Payment expected on delivery” checkbox identifies outstanding COD balances before fulfillment. Completed deliveries with a remaining balance are reported as unpaid delivered orders. Pending cake prices produce an unknown balance and contribute nothing to outstanding totals; drafts, inquiries and cancelled orders are outside collectible totals. Their actual receipts remain visible. The owner-only `order_payment_summary` view and `listPaymentSummaries()` in `src/lib/payment-data.ts` expose per-order and aggregate values for future Today and Payments pages.

For the existing hosted development project, both [202612220001_payments.sql](supabase/migrations/202612220001_payments.sql) and [202612220002_payment_integrity.sql](supabase/migrations/202612220002_payment_integrity.sql) were manually applied and their payment workflow was verified against `cakewalk-dev` on December 22, 2026. Both migrations are additive and preserve existing orders and receipt versions. The integrity migration adds guarded full-balance submissions, an independent payment revision, automatic clearing of COD for pickup, and consistent snapshot reads. Local database tests apply both migrations to the seeded baseline and an existing receipt correction chain. When using the CLI in the future, reconcile each manually applied migration version using the procedure below.

Pending receipt attempts are saved locally with the original request ID before contacting the server. A confirmed receipt is reconciled from the history after a reload; an unresolved attempt can be retried with its original details. The owner sign-out confirmation clears these attempts along with order drafts. When using the full-balance button, the database verifies the displayed balance again while recording the receipt. Manual amounts can still intentionally exceed the balance and create credit.

Verification on December 22, 2026: 29 Vitest tests pass, including migration compatibility, duplicate retries, stale balance and correction checks, receipt recovery, precision and authorization. The hosted payment-specific Playwright workflow passed in 34.7 seconds. It verified COD, a committed receipt recovered after an interrupted response, payment after fulfillment, corrections, voids and simultaneous competing full-balance submissions with exactly one accepted request. A retry of that request returned the original receipt ID. The persisted synthetic order is completed and paid (90000 paise), with zero balance or credit, five receipt versions and an invalidated reminder. Both interrupted test fixtures were cancelled and excluded from outstanding totals. Hosted checks denied anonymous reads and all four payment RPCs, and denied direct receipt updates by the owner.

## Local setup

Requirements: Node.js 22+ and npm. Docker is optional for a full local Supabase stack. The embedded migration tests require only npm and Node.

```powershell
npm ci
Copy-Item .env.example .env.local
```

Create a dedicated synthetic-data Supabase project, or use Supabase CLI with Docker on a suitable machine. For the hosted `cakewalk-dev` project, run [the core migration](supabase/migrations/202612200001_core.sql) once in its SQL Editor. The initial hosted installation is intentionally manual. See [manual migration and future CLI reconciliation](#manual-migration-and-future-cli-reconciliation) before deploying via the CLI. For local development with the CLI installed, run `supabase start` from this directory to apply the local configuration, migration and seed. The CLI prints the local project URL, publishable key and Studio URL; use those instead of hosted credentials. Use a dedicated isolated synthetic project for this phase.

For the hosted development project, keep the Data API enabled, automatic API grants disabled, and automatic RLS enabled. The migration explicitly grants the authenticated role the M1 read paths, push registration/update, and the owner-checked order RPC. It revokes unused privileges from app-owned objects, including `anon` and `service_role`; hosted Storage's existing role privileges are restricted by the bucket's owner-only policies. Rate card and reference metadata remain outside the Data API until their workflows are implemented. The GitHub integration is optional for the manual SQL Editor setup.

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

### Manual migration and future CLI reconciliation

The M1 hosted database was initialized through the Supabase SQL Editor. The existing migration file is the canonical schema baseline and must be retained under its original version. The owner account and synthetic seed data are separate setup steps.

| Baseline record | Value |
|---|---|
| Hosted project | `cakewalk-dev` (Mumbai, India) |
| Project reference | `gqenllrcstovnegpmrih` (configured Supabase URL) |
| Migration version | `202612200001` |
| Source file | [`supabase/migrations/202612200001_core.sql`](supabase/migrations/202612200001_core.sql) |
| Source SHA-256 (recorded December 21, 2026) | `242070AF1BD8014D8B7B14C12FEE6A537A5F4325A77FFB5674E528AD86366126` |
| Application method | Manual, entire file in SQL Editor, once |
| Application status | User confirmed successful manual setup on December 21, 2026; hosted public signups disabled, anonymous reads denied on all nine application tables, owner authentication and seeded data verified, and authenticated order workflow passed; full schema comparison and Storage policy verification pending |
| Remote CLI history status | Pending inspection and reconciliation |

After successful execution, record the application date, confirm the project reference and update the status above. Preserve the applied migration unchanged. If the SQL Editor returns an error or the migration is only partially applied, inspect the actual schema and resolve the error before proceeding.

**Required before the first CLI-based deployment to this project**

SQL Editor execution creates database objects without necessarily registering a migration version in `supabase_migrations.schema_migrations`. A later CLI push could otherwise attempt to replay the core migration. Reconcile the history only when the actual database matches the canonical baseline.

1. Install/use the Supabase CLI and confirm its version. Authenticate, link to the exact development project reference shown in the dashboard, and inspect remote migration history. The examples below use CLI v3 syntax, which explicitly targets the remote project. With older CLI versions, use their corresponding `--linked` option where required.

   ```powershell
   supabase --version
   supabase login
   supabase link --project-ref YOUR_CAKEWALK_DEV_PROJECT_REF
   supabase migration list --remote
   ```

2. Confirm that `202612200001` is recognized as the existing local version. Verify that the remote schema actually contains the entire baseline, including table constraints, functions, RLS policies, grants and the private Storage policies. With Docker and the baseline migration available, a read-only schema comparison against the linked project can help identify drift:

   ```powershell
   supabase db diff --remote --schema public,private,storage
   ```

   Review the output without applying it or generating another baseline migration. If later local migrations have already been added, perform the comparison from an isolated checkout containing the baseline migration only. Account for platform-managed schema differences separately and verify Cakewalk's objects and effective ACLs. The bucket record is data, so also verify it independently in SQL Editor:

   ```sql
   select id, public, file_size_limit, allowed_mime_types
   from storage.buckets where id = 'cake-references';
   ```

   Expect the `cake-references` bucket to be private (`public = false`), with its configured 5 MiB size limit and JPEG, PNG and WebP MIME types. If migration history shows the version as present, verify its schema as usual and skip the repair command. If schema verification fails, stop and investigate the discrepancy before marking any version applied.

3. Only if the baseline is present in full but `202612200001` is missing from the remote history, record that existing migration as applied. This command changes the tracking record only. Confirm the target project when the CLI prompts.

   ```powershell
   supabase migration repair 202612200001 --status applied --remote
   ```

4. List the remote history again and preview the deployment:

   ```powershell
   supabase migration list --remote
   supabase db push --remote --dry-run
   ```

   `202612200001` should appear in both the local and remote columns. The dry run should show no pending migrations for the current baseline, or only genuinely new versions for subsequent changes. If the baseline appears pending, do not make a real push. A verified history and dry run are required before CLI deployment or enabling automated GitHub-based migrations. Keep the manual baseline file; generating a second initial schema migration or resetting the hosted database would be inappropriate for this reconciliation.

Update the baseline record after reconciliation. Check each remote project's actual history independently; a migration can already be applied in development while pending in a new environment. See [Supabase migration tracking and repair](https://supabase.com/docs/guides/deployment/database-migrations) and the [CLI v3 migration guide](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3).

### Tests

```powershell
npm run lint
npm run typecheck
npm test
npm run test:layout
npm run build
npm run test:e2e
```

If Playwright's managed server cleanup stalls on Windows, start the built app in one terminal with `npm run start -- --hostname 127.0.0.1 --port 3100`; in a second PowerShell terminal set `$env:E2E_REUSE_SERVER='1'` and run `npm run test:e2e`. Stop the first terminal's app after the tests. This was the successfully completed browser test path in the initial Windows workspace.

Vitest runs deterministic rules and the actual SQL migration using PGlite, with a minimal test model of Supabase's auth/storage schemas and roles. This validates PostgreSQL transactions, relationships and access policies without Docker. It also exercises the notification and click handlers in the service worker against simulated APIs. The responsive layout suite renders the actual owner pages with synthetic fixtures in installed Chrome at 320, 390, 768, 1000, 1280 and 1440px, covering Today, Orders, new/edit order and Settings. It checks navigation, columns, touch-size layout, sticky save placement, control presence and horizontal overflow. Hosted Supabase testing remains a separate gate. Playwright runs against the production build in installed Chrome to check mobile layout, login redirects, manifest/worker resources, unauthenticated push rejection and service-worker activation with granted browser permission. To run the optional authenticated synthetic workflow, configure `.env.local` from the dedicated test project and set `E2E_OWNER_EMAIL` and `E2E_OWNER_PASSWORD` in your shell for the test account. This test also resizes the same in-progress order between phone and desktop widths, creates synthetic data and attempts to close its test order. Never use a real owner account that contains live orders for these tests.

When the two test credentials are stored in the Git-ignored `.env.local`, load them directly into Playwright without printing their values:

```powershell
node --env-file=.env.local node_modules/@playwright/test/cli.js test
```

### Verification results for M1

| Check | Result |
|---|---|
| ESLint | Passed, zero errors or warnings |
| TypeScript | Passed |
| Next.js production build | Passed |
| Vitest | 17 passed across 3 test files (domain rules, embedded PostgreSQL grants and owner policies, service worker handlers) |
| Responsive layout suite | 6 viewport cases passed across all five owner views using synthetic fixtures |
| Hosted owner authentication, persistence and access | Passed; owner identity verified, initial seeded record counts matched, anonymous table reads and order RPC denied, protected metadata reads and direct owner order updates denied. The latest synthetic order had one customer, two cake prices of 80000 and 65025 paise, a 12550-paise delivery charge, a 157575-paise total, a completed requirement, cancelled status and an invalidated reminder. |
| Playwright | 4 passed, including the previously skipped authenticated multi-cake workflow against `cakewalk-dev`. Verified customer search by name and normalized phone, customer reuse, order search, pending and agreed prices, pickup/delivery charges and totals, mobile/desktop resizing, draft recovery, database persistence, cancellation and sign-out access restrictions. |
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
4. Tap the test notification and verify that Today opens (sign-in is required if the session expired). The service worker does not cache private data. Scheduled dispatch and retries require the reminder worker with its schedule enabled.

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
- The hosted `cakewalk-dev` authentication and synthetic order workflow passed verification on December 21, 2026. Embedded DB tests exercise migration SQL. Full hosted schema comparison, hosted Storage verification, HTTPS deployment and actual Android phone delivery remain pending. No paid resources were provisioned during the initial implementation.
- The prominent voice entry area identifies the upcoming feasibility prototype. Voice recording/transcription and AI extraction are deferred to M2/M6. Customer storefront and actual inquiry notification are M4; seeded inquiries demonstrate unread/reviewed states now.
- Current workspace began without a git repository. Project source and migration files are ready for version control. No external repository or deployment was created.

See [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md) for the next milestones, voice test cases, cost estimates, full reminder worker strategy and pilot gates.
