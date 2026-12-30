# Cakewalk Studio product requirements

**Cakewalk** is the bakery. **Cakewalk Studio** is the private application its owner uses to manage work. This document describes the current owner workflow and the checks required before a pilot. The [original milestone plan](docs/archive/IMPLEMENTATION_PLAN.md) is superseded.

## Product goal

The baker takes requests by phone and messaging apps. Details often arrive in several conversations. By opening Today, the baker should be able to answer three questions: What needs attention? What exactly did I promise? What is still unpaid?

The primary device is an Android phone. Use English interface text, support Hindi, English and Hinglish voice notes, and keep manual entry available when recording or extraction fails. Dates and deadlines follow Asia/Kolkata. One designated owner manages the workspace.

## Current scope and acceptance criteria

### Capture a request

- Start a draft or inquiry without committing to a sale. Search for an existing customer or enter a name without a phone number. Reuse a customer only after explicit selection. A shared number does not establish identity.
- Keep multiple cakes for one occasion on one order. Each cake can have its own flavour, weight, design, inscription, preparation checklist and agreed price. Preserve free-text details that do not fit a checklist.
- Record pickup or delivery, the date, optional time and delivery details. Allow incomplete information while discussing the order. Confirmation requires a customer, a fulfillment date and at least one cake. Default to pickup. Delivery starts at INR 100 and the owner can change the fee.
- Accept a voice note of up to 60 seconds and 2 MiB. Present up to five separate orders or tasks for review. Two cakes for the same order should stay together. Let the owner correct or discard suggestions and save each item independently. A recording must never confirm an order or post a payment on its own.
- Show save failures and keep the local order draft available for review. When another device has changed the same order, require the owner to reopen it before overwriting the newer version.

### Plan and finish work

- Today groups active orders by urgency and date and surfaces inquiries. Use Orders to find earlier work and Calendar to review scheduled work.
- Show incomplete tasks marked important or due through three days from today, including overdue tasks. Keep standalone tasks separate from cake requirements.
- The normal flow is **Draft or Inquiry, then Confirmed, then Done**. Done means the customer collected the order or it was delivered. The owner may undo Done to Confirmed. Cancellation requires confirmation and is terminal. Unchecked requirements do not block completion.
- Rescheduling replaces the old reminder schedule. Completion and cancellation remove the order from active work and invalidate pending reminders. Reopening creates a fresh schedule.

### Track money

- The baker sets prices manually in INR. An unpriced cake keeps the total pending. An explicit zero is a known price. Add the delivery fee once per order.
- Record full or partial receipts separately from fulfillment. A retry must not duplicate a receipt. Correcting a receipt requires a reason and preserves its history. A zero correction voids the receipt.
- Keep unpaid completed orders visible in Payments. Show overpayment as credit. Exclude drafts, inquiries, cancelled orders and unknown balances from collectible totals. Cancellation never creates a refund. Group balances by customer identity, even when names match.

### Remind the owner

The preparation review is due at 6 PM India time. The worker combines the evening review into one daily digest. Confirmation after the preceding evening cutoff makes a same-day or late order eligible for an urgent reminder at the next enabled poll. The owner must still be able to find the work in Today.

The worker is deployed with scheduling disabled. Test notifications are available to subscribed devices. Record provider acceptance separately from observed delivery. Keep names, addresses, payment details and cake instructions off the lock screen.

## Pilot gates

Use synthetic data until the owner approves customer-data handling, retention and recovery. Before relying on Cakewalk Studio for live work:

1. Confirm the designated owner identity and access restrictions. Demonstrate login recovery and a restore in an isolated project using the [operations guide](docs/operations.md).
2. On the owner's phone, review a mixed-language order with two cakes and a separate task. Correct a misunderstood detail, save each item and verify the saved records. Repeat manually with the microphone blocked.
3. Verify a reschedule, an interrupted receipt retry and a completed order with an unpaid balance. Check that another device sees the saved state.
4. Follow the [phone verification procedure](docs/reminder-worker.md#manual-phone-verification) with the screen locked and app closed. Verify the manual notification and a due worker notification before enabling scheduled sends. Check retries and cancellation with synthetic orders.

During the pilot, ask the baker which details required correction, which work was missed and whether the daily review fits the bakery routine. Record observations before making claims about accuracy or time saved.

## Outside the current scope

Customer-facing storefronts, public inquiries, gallery publishing, editable rate cards, automatic quotes, payment processing, refunds, inventory and multi-staff access are outside the owner pilot. Cakewalk's public prices and photos require owner approval. The private image bucket alone does not provide an upload or publishing workflow.

See [architecture](docs/ARCHITECTURE.md) for implementation details and [operations](docs/operations.md) for setup, migration history and recovery.
