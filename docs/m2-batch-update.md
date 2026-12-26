# M2: editable multi-item voice capture

## Install

This ZIP is an overlay for the exact uploaded cakewalk-latest snapshot, not a
full repository. Back up your untracked work and stop the development server.
From the bakery-studio folder, in PowerShell:

```powershell
Expand-Archive -Path "$HOME\Downloads\cakewalk-m2-batch-update.zip" -DestinationPath . -Force
npm run dev
```

No new SQL migration, dependency, key, or environment setting is needed for this
update. The earlier optional-phone migration must already be applied if saving
a customer without a phone number. Do not overwrite later local edits blindly.

## Test after installation

On New order, record and review the following synthetic notes:
- "Riya ke liye kal do cakes banane hain, ek half kg chocolate truffle 800
  rupaye ka aur ek one kg pineapple cake 1200 ka. Dono shaam ko 6 baje pickup
  honge." Expect one order with two cakes.
- "Kal Priya ka 1 kg chocolate cake 1200 rupaye ka 5 baje pickup hai, aur Rohan
  ka half kg pineapple cake 700 rupaye ka 7 baje pickup hai." Expect two
  independently editable orders.
- "Priya ka birthday cake banana hai Saturday ke liye chocolate flavour bola
  hai baki design aur weight abhi confirm nahi hua hai." Expect missing fields
  blank; enter a price/weight manually if known.
- "Kal Meera ka red velvet cake banana hai 1 kg 1500 rupees ka aur aaj fresh
  cream aur strawberries khareedni hai. Kal subah cake boxes bhi lene hai."
  Expect one order and two tasks; morning goes in task notes.
- "Riya ka birthday cake banana hai kal ke liye sham ko 6 baje dena hai aur two
  tier chocolate cake hai." Expect physical two-tier design, not the special
  pricing category.

Use the existing Save draft / Confirm order or Add task buttons, one item at a
time. Customer name is needed for a confirmed order; phone is optional. If the
fulfillment method is unclear, select pickup or delivery. If delivery is selected
without a charge, explicitly enter the amount or 0. No provider-generated
proposal is automatically saved. Manual typing remains available, and the manual
draft remains mounted during review. Discarding one item doesn't discard others.

## Architecture and limits

- One Gemini audio request, structured batch of up to five independent items.
  Separate customers or fulfillment commitments; multiple cakes under one common
  order; preserve standalone tasks. Reject invalid/oversize responses as a batch.
  Keep the full transcript and warnings visible for review. A schema cannot
  prove semantic completeness or accuracy: compare to the transcript.
- Existing authenticated action and order/task validation are reused; each item
  gets stable identifiers and separate save/discard controls. No database calls
  from the provider. No automatic customer matching or invented numeric values.
- Missing pickup/delivery must be resolved before saving; source uses the
  existing Other option, unspecified task importance is unchecked. Cake price
  and weight remain null until actually provided. Provider-level error codes
  and status are logged without transcripts or keys, and a temporary failure
  allows a manual retry of the same recording (one additional API call).
- Review items and retry audio remain in memory only; complete review before
  leaving/reloading. Navigation warnings cover normal links and browser unload,
  not every possible client-side navigation. A failed save is not silently
  treated as a success. Verify the database after an uncertain network failure.
- Existing 60-second recording and 2 MiB validation cap remain unchanged.
  Durable server rate limiting, real-audio evaluation on Android with typical
  kitchen noise, and provider privacy review remain before wider deployment.
  Audio is sent to Gemini; no audio is retained by Cakewalk.

## Verification

The selected unit/regression suite passed 71 tests (3 live suites skipped);
typecheck, changed-file ESLint and production build passed. The five regression
fixtures use mocked model responses and verify contracts/mapping, not model
accuracy. An isolated Chromium test at 390px using simulated MediaRecorder and
synthetic server actions exercised retry, editable fields, separate saves,
manual-draft retention and cancel. Temporary fixtures/stubs are not included.
Actual provider, authenticated Supabase saves and Android microphone were not
called/tested here. No API credits used, no commit or push.
