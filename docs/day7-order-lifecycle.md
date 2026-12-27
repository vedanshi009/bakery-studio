# Day 7 — simple order fulfillment

The single-owner bakery does not need a mandatory preparation state machine.

- Draft/Inquiry → Confirmed → Done (picked up/delivered).
- Active or unconfirmed orders can be cancelled, after confirmation. Cancelled is terminal.
- Done can be undone to Confirmed. Cake details and payments stay attached to the same ID.
- Existing Preparing/Ready records are shown as Confirmed, remain active and can be completed or cancelled. The old stored status values and prepared flags are preserved for backward compatibility; new orders cannot enter those stages.
- Special preparation requirements remain optional. Completion does not mark them checked or require them to be checked.
- Done removes the order from the active Today agenda; unpaid balances remain in Payments. Cancellation excludes the order from outstanding totals without creating a refund or changing a receipt. Refund recording is a future feature; do not void legitimate historical receipts to simulate a refund.
- The saved order summary remains collapsible, with the existing cake emojis and colors.

## Design and reliability

The browser sends only order ID, expected revision, target and a stable request UUID to a server action. The server checks the owner session and validates the request with Zod. The database RPC checks owner authorization again, locks the order, and checks the expected revision. A stale update is rejected. Status, revision, audit event and reminder changes commit together. No financial data is mutated.

A retry after a lost response reuses its request UUID. The audit table records transitions after this migration; an exact retry returns the original committed revision and does not create another audit event or reminder. Reloading reads the authoritative record. There is no full version history of every field.

Existing pending/claimed/failed reminders are invalidated on Done or Cancel. Undo creates a new schedule revision and a new pending reminder, using the same India-time rule as the existing save function. An already-sent notification cannot be recalled. A future notification worker must check current status and schedule revision before sending (and handle delivery retries).

The existing atomic save_order RPC is retained, with simplified valid transitions and no cake-prepared gate. It still permits old clients to complete or cancel while saving order details because those transitions are audited and maintain reminder behavior. The new UI uses the narrower RPC for fulfillment.

## Deploy to dev first

1. Back up the development database if it contains useful data. Verify the project is cakewalk-dev, not production.
2. Apply only supabase/migrations/202612260001_order_lifecycle.sql in Supabase SQL Editor. This is a single transaction; do not reapply the baseline or other migrations. It adds a history table and changes RPC logic; preserves existing data.
3. Run npm test and npm run typecheck. Restart the Next dev server, then open /studio.
4. Create a synthetic confirmed order with a known price, partial payment and uncompleted optional requirement. Mark done: it disappears from active Today, payment balance is unchanged. Undo: it returns, receipt/cakes unchanged. Cancel: verify the confirmation and retained receipts, no outstanding total contribution.
5. Open another synthetic confirmed order in two independent tabs. Mark done in one. Attempt cancel from stale tab. If the second tab did not refresh automatically, it must reject the stale revision; reload and see Done. Neither action should change receipts.
6. Check the 390px mobile view. Ensure Done, Cancel, Undo and the collapsed editor are clear and accessible. Run npm run test:layout with installed Chrome if desired.
7. Commit only after reviewing the diff and approving the development smoke test.

Automated SQL tests use PGlite with simulated Supabase roles; hosted Supabase and browser interaction still require testing. No voice API calls are needed for these tests.
