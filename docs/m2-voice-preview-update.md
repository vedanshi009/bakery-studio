# Cakewalk M2: microphone preview and optional phone numbers

## Install (Windows / PowerShell)

This is an overlay of changed/new files, not a replacement repository. It was
prepared against the supplied December 25 source snapshot. If you have edited
any of these files since uploading it, compare and merge those changes first.
Keep a copy of your work (especially untracked files) before overwriting.

From the bakery-studio repository:

```powershell
Expand-Archive -Path "$HOME\Downloads\cakewalk-m2-update.zip" -DestinationPath . -Force
git status --short
```

No .env.local, recordings, API keys, customer records, dependency lockfile,
or old migrations are included. No API calls, commits, pushes, or hosted
database changes were made.

## Database (dev first)

Review and run the new migration
`supabase/migrations/202612250001_optional_customer_phone.sql` in the
**development** Supabase project before saving customers without phone numbers.
It only drops the NOT NULL constraint on the customer phone column. The name
constraint, customer IDs, existing phone values, row-level security, and
existing payment/order relationships remain intact. The existing non-null
length check is preserved. The application normalizes omitted or blank
phones to null before saving through the existing RPC.

Do not run previous migrations again or reset your database.

## Test locally

```powershell
npx vitest run tests/domain.test.ts tests/extraction.test.ts tests/transcription.test.ts tests/voice-actions.test.ts tests/voice-recorder.test.ts tests/optional-phone.test.ts
npm run typecheck
npm run dev
```

1. Make sure your existing .env.local includes GEMINI_API_KEY (never print it).
2. Sign in and open Today > New order.
3. Tap Record voice note, allow the microphone, and speak a synthetic order.
   Example: "Kal Riya ka aadha kilo chocolate cake, dedh hazaar rupaye."
4. Tap Stop & process. Confirm the transcript, order/task type, price, weight,
   date, and any uncertain fields in the preview.
5. Try cancel, permission denial, empty recording, repeated taps, and going
   to another screen while recording. Check the browser microphone indicator
   goes off after you stop or cancel. Test a Hindi standalone task as well.
6. The preview deliberately does not populate or save the form yet. You can
   still enter an order manually beneath it; no automatic AI save occurs.
7. Verify a manual order with a name and no phone can be saved after applying
   the migration. Try a blank name (must be rejected if creating a customer).
8. Test on real Android Chrome/PWA via HTTPS, including the actual recorded
   audio format. Localhost works on the development machine; an ordinary
   insecure LAN HTTP address generally does not allow microphone access.

## Scope and decisions

- Replaced the existing Speak your order placeholder, matched existing CSS
  variables, and left navigation and manual orders/tasks unchanged.
- Native MediaRecorder; no new dependency. Tap start/stop, timer, cancel,
  retry, safe errors and stale-response guards. Prefer WebM/Opus and send
  the actual content type. Client stops at 60 seconds (best effort; mobile
  timers can be throttled) and cancels when the recording page becomes hidden.
- Client and server share a 2 MiB size limit. Next.js bodySizeLimit is 3 MB,
  including multipart overhead. This global setting also applies to other
  server actions; confirm hosting platform upload/function limits.
- Gemini direct audio remains the single primary provider. An authenticated
  action returns a validated, temporary preview; it cannot save to the DB.
- Customer names are still required when confirming an order; phone numbers
  are optional, with distinct UUIDs. Existing customer search handles null.
- The preview and audio are kept in memory; raw audio is not stored by
  Cakewalk. Provider-side data policies still apply.
- The server checks the declared MIME type and byte size, not decoded
  duration or actual file signature. The 60-second timer is client-side,
  not a security boundary. Enforce durable per-owner request limits before
  deployment. Avoid real customer data on a provider free tier until its
  privacy/retention settings are reviewed.

## Verified in the supplied snapshot

- 43 targeted tests passed; 3 opt-in live suites skipped (no API calls).
- TypeScript, targeted ESLint, and production build passed.
- Real migration/phone test used in-memory PostgreSQL (PGlite), exercising
  the existing RPC, preserving a prior phone, and creating two distinct
  same-name customers without phones.
- Full original database/e2e tests were not run: the export omitted
  supabase/seed.sql, public/ and task/environment-specific Playwright config.
- Real browser microphone/Android, provider processing, and hosted database
  migration remain unverified. Tests simulate recorder events in Node.

Next: once browser capture works, map the validated proposal into editable
existing order/task forms, with explicit confirmation before saving.
