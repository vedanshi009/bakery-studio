# Cakewalk Studio M2: microphone preview and optional phone numbers

The [optional phone migration](../supabase/migrations/202612250001_optional_customer_phone.sql) allows an omitted phone number while preserving the length check for supplied values. See [database setup](operations.md#local-setup) before running the examples.

## Test locally

```powershell
npm test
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
6. Open each editable proposal and correct a field. Discard one item and save another. Verify only the saved item appears in the workspace.
7. Verify a manual order with a name and no phone can be saved after applying
   the migration. Try a blank name (must be rejected if creating a customer).
8. Test on real Android Chrome/PWA via HTTPS, including the actual recorded
   audio format. Localhost works on the development machine; an ordinary
   insecure LAN HTTP address generally does not allow microphone access.

## Scope and decisions

- Native MediaRecorder; no new dependency. Tap start/stop, timer, cancel,
  retry, safe errors and stale-response guards. Prefer WebM/Opus and send
  the actual content type. Client stops at 60 seconds (best effort; mobile
  timers can be throttled) and cancels when the recording page becomes hidden.
- The client and server share the 2 MiB audio limit. See [voice limits](ARCHITECTURE.md#voice-notes).
- Gemini direct audio remains the single primary provider. An authenticated
  action returns a validated, temporary preview; it cannot save to the DB.
- Customer names are still required when confirming an order; phone numbers
  are optional, with distinct UUIDs. Existing customer search handles null.
- The preview and audio are kept in memory; raw audio is not stored by
  Cakewalk Studio. Provider-side data policies still apply.
- The server checks the declared MIME type and byte size, not decoded
  duration or actual file signature. The 60-second timer is client-side,
  not a security boundary. Enforce durable per-owner request limits before
  deployment. Avoid real customer data on a provider free tier until its
  privacy/retention settings are reviewed.

## Verification

See the [current test guide](operations.md#tests). Simulated recorder events cannot establish microphone quality. Check the [multi-item examples](m2-batch-update.md) on the intended device.
