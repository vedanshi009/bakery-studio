# Cakewalk Studio operations

Use synthetic data for setup and recovery drills. For worker deployment and phone tests, see the [reminder runbook](reminder-worker.md).

## Local setup

Use Node.js 22+ and npm. Local Supabase and the CLI schema comparison require Docker. From the repository root, run the following in PowerShell.

```powershell
npm ci
Copy-Item .env.example .env.local
```

Use a fresh Supabase test project. Apply **all** [SQL migrations](../supabase/migrations) once in filename order, starting with [the core schema](../supabase/migrations/202612200001_core.sql). In the hosted SQL Editor, run each file separately and stop on errors. For a local stack, run `supabase start` with Docker and use the local project settings. For existing databases, follow the [reconciliation procedure](#manual-migration-and-future-cli-reconciliation) first.

Keep the Data API enabled, automatic API grants disabled and RLS enabled. The migrations define the required grants and policies.

1. In Supabase Authentication, create a synthetic test owner login (email/password). Disable new user signups. Copy the account's UUID from the Users page.
2. Run the following in the SQL Editor with that UUID. Only one owner account may be provisioned.

```sql
insert into public.owner_account (user_id)
values ('YOUR-TEST-OWNER-UUID');
```

3. Optionally run [supabase/seed.sql](../supabase/seed.sql) in the test project. It inserts fictional customer placeholders and date-relative orders, including a multi-cake delivery with pending price and an unread inquiry.
4. Populate `.env.local` with the project's URL and publishable key. These are the only Supabase credentials required by this app. Keep account credentials and VAPID private key out of source control.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=https://your-test-project.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-publishable-key
```

Keep secrets in the ignored `.env.local`. For voice input, set `GEMINI_API_KEY` on the server. Omit `GEMINI_MODEL` to use the built-in default. See [voice capture](voice-capture.md) and [Web Push setup](reminder-worker.md#web-push-setup).

```powershell
npm run dev
```

Open `http://localhost:3000/login`. Sign in with the synthetic owner account. Without configured Supabase, the login page displays a setup notice and studio pages redirect to sign-in.

## Manual migration and future CLI reconciliation

The development database was initialized manually in the SQL Editor. Preserve the [original baseline](../supabase/migrations/202612200001_core.sql) and its version `202612200001`. The owner and seed data are separate setup steps.

Recorded baseline SHA-256: `242070AF1BD8014D8B7B14C12FEE6A537A5F4325A77FFB5674E528AD86366126`

The Day 11 check returned NULL for the migration history table. Automated checks passed for columns, access policies, grants and function bodies. The designated owner UUID still needs independent confirmation. Verify the target and compare every manually applied migration before the first remote push.

**Required before the first CLI-based deployment to this project**

SQL Editor execution creates database objects without necessarily registering a migration version in `supabase_migrations.schema_migrations`. A later CLI push could otherwise attempt to replay the core migration. Reconcile the history only when the actual database matches the canonical baseline.

1. Install/use the Supabase CLI and confirm its version. Authenticate, link to the exact development project reference shown in the dashboard, and inspect remote migration history. The examples below use CLI v3 syntax, which explicitly targets the remote project. With older CLI versions, use their corresponding `--linked` option where required.

   ```powershell
   supabase --version
   supabase login
   supabase link --project-ref YOUR_PROJECT_REF
   supabase migration list --remote
   ```

2. Confirm that `202612200001` is recognized as the existing local version. Verify that the remote schema actually contains the entire baseline, including table constraints, functions, RLS policies, grants and the private Storage policies. With Docker and the baseline migration available, a read-only schema comparison against the linked project can help identify drift:

   ```powershell
   supabase db diff --remote --schema public,private,storage
   ```

   Review the output without applying it or generating another baseline migration. If later local migrations have already been added, perform the comparison from an isolated checkout containing the baseline migration only. Account for platform-managed schema differences separately and verify Cakewalk Studio's objects and effective ACLs. The bucket record is data, so also verify it independently in SQL Editor:

   ```sql
   select id, public, file_size_limit, allowed_mime_types
   from storage.buckets where id = 'cake-references';
   ```

   Expect the `cake-references` bucket to be private (`public = false`), with its configured 5 MiB size limit and JPEG, PNG and WebP MIME types. If migration history shows the version as present, verify its schema as usual and skip the repair command. If schema verification fails, stop and investigate the discrepancy before marking any version applied.

3. Only if the baseline is present in full but `202612200001` is missing from the remote history, record that existing migration as applied. This command changes the tracking record only. Confirm the target project when the CLI prompts.

   ```powershell
   supabase migration repair 202612200001 --status applied --remote
   ```

4. Repeat the comparison and history check for each subsequent manually applied version. Repair only versions individually verified as present. List the remote history again and preview the deployment:

   ```powershell
   supabase migration list --remote
   supabase db push --remote --dry-run
   ```

   `202612200001` should appear in both the local and remote columns. The dry run should show no pending migrations for the current baseline, or only genuinely new versions for subsequent changes. If the baseline appears pending, do not make a real push. A verified history and dry run are required before CLI deployment or enabling automated GitHub-based migrations. Keep the manual baseline file; generating a second initial schema migration or resetting the hosted database would be inappropriate for this reconciliation.

Record the project, versions and date privately after reconciliation. Check each remote project's actual history independently; a migration can already be applied in development while pending in a new environment. See [Supabase migration tracking and repair](https://supabase.com/docs/guides/deployment/database-migrations) and the [CLI v3 migration guide](https://supabase.com/docs/guides/local-development/cli/migrating-to-v3).

## Tests

```powershell
npm run lint
npm run typecheck
npm test
npm run test:layout
npm run build
npm run test:e2e
```

If Playwright's managed server cleanup stalls on Windows, start the built app in one terminal with `npm run start -- --hostname 127.0.0.1 --port 3100`; in a second PowerShell terminal set `$env:E2E_REUSE_SERVER='1'` and run `npm run test:e2e`. Stop the first terminal's app after the tests.

Vitest uses PGlite with simulated Auth and Storage schemas. Browser tests use installed Chrome. Run the production build before Playwright. To run the optional authenticated synthetic workflow, configure `.env.local` from the dedicated test project and set `E2E_OWNER_EMAIL` and `E2E_OWNER_PASSWORD` in your shell for the test account. This test also resizes the same in-progress order between phone and desktop widths, creates synthetic data and attempts to close its test order. Never use a real owner account that contains live orders for these tests.

When the two test credentials are stored in the Git-ignored `.env.local`, load them directly into Playwright without printing their values:

```powershell
node --env-file=.env.local node_modules/@playwright/test/cli.js test
```

## Payments and recovery

Open a saved order's Payments section to record full or partial receipts, optionally selecting Cash, GPay/UPI or Other and the actual payment date (Asia/Kolkata). Use the full-balance button for a final payment. Corrections require a reason and create a new receipt version; a zero-amount correction voids a receipt while retaining its history. Payment records are independent of order status and can be recorded after fulfillment. Overpayments appear as credit, and price edits never rewrite receipts.

The per-order “Payment expected on delivery” checkbox identifies outstanding COD balances before fulfillment. Completed deliveries with a remaining balance are reported as unpaid delivered orders. Pending cake prices produce an unknown balance and contribute nothing to outstanding totals; drafts, inquiries and cancelled orders are outside collectible totals. Their actual receipts remain visible. The owner-only `order_payment_summary` view and `listPaymentSummaries()` in `src/lib/payment-data.ts` expose per-order and aggregate values for the workspace.

Pending receipt attempts are saved locally with the original request ID before contacting the server. A confirmed receipt is reconciled from the history after a reload; an unresolved attempt can be retried with its original details. The owner sign-out confirmation clears these attempts along with order drafts. When using the full-balance button, the database verifies the displayed balance again while recording the receipt. Manual amounts can still intentionally exceed the balance and create credit.

## Data protection and recovery

Private tables use RLS and explicit grants. The single `owner_account` row identifies the only authenticated owner. Tasks and push subscriptions have limited direct writes. `save_order` validates ownership, row revision, status, stable child IDs and related reminder changes in one transaction. Store amounts in integer paise and fulfillment schedule in Asia/Kolkata. Uploaded reference bucket is private with owner-only policies and image MIME/size limits. The schema includes reference metadata and a private bucket.

The editor persists unsaved form input in browser local storage keyed by owner and order. It clearly labels local drafts, offers restoration after closure, and clears them after a confirmed successful save. Stale drafts can be reviewed before discarding. A revision conflict prompts reopening. Sign-out clears this owner's local drafts after confirmation. Use the owner's personal device; browser storage is local and recovery across devices requires the server record. No offline synchronization or service-worker customer data cache exists. A pending draft can contain customer data on the device, so use synthetic data until retention and access procedures are approved.

### Backup and account recovery before pilot

1. Keep the Supabase project under the bakery owner's controlled admin account, with a verified recovery email and MFA for the admin account. Store credentials in a password manager. The pre-provisioned app account can be reset through the Supabase Auth dashboard or configured password-recovery flow, then sign in again. Verify `owner_account.user_id` references the intended Auth account. If an account must be replaced, change that singleton row through a verified admin session, revoke the old user's sessions and deactivate old push subscriptions. Never open signup to recover access.
2. Verify the selected provider plan's automatic database backup schedule and retention. For a synthetic recovery drill, create a fresh isolated project and restore a database export using the provider's documented process. Verify customers, orders, every cake/requirement, saved prices and reminder history. Export private Storage objects separately; a database backup alone does not reconstruct their file bytes. Verify restored objects and attachment paths. [Supabase backups](https://supabase.com/docs/guides/platform/backups)
3. Check permissions and make owner login/recovery and notification re-registration work after restore. Disable or hold the reminder worker while restoring, validate active order schedules against the actual time, then enable it only on the intended environment to avoid duplicate notifications. Document the recovery time with synthetic data. Approve data retention and backup access before any real customer data.

See [order entry requirements](../Bakery_PRD.md#capture-a-request) for fulfillment defaults and customer selection.
