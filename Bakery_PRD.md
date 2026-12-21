# Home Bakery Studio — Product Requirements Document

Version 0.3 · December 20, 2026 · Conditionally approved scope for M0/M1; draft prices pending approval
Intended audience: bakery owner, product designer and Codex-assisted developer.
Working title only; use the bakery's real brand once confirmed.

## 1. Product vision

Give a home baker one reliable place to remember every cake, deadline and special instruction, while offering customers a beautiful way to discover her work and request a custom cake. Preserve phone and WhatsApp ordering. The owner should not have to migrate all conversations into a new system.

### Current workflow and evidence

- Customers contact the baker by phone or social channels; she records orders in her phone's Notes app.
- She asks customers for confirmed dates but sometimes forgets dates or specific design, flavour, ingredient and special requirements.
- Orders arrive with different lead times, including the same day. She generally bakes on the day of delivery or the preceding day.
- She prefers English interface text and voice input in both Hindi and English, including mixed-language Hinglish. Her current device is Android.
- Pricing follows common sizes and customization tiers; supplied examples: ₹500 for a simple 0.5 kg cake, ₹800 for a customized cake (assume 0.5 kg), ₹1,200 for a 1 kg cake (assume simple), and ₹1,500 or more for a specially customized 1 kg cake. Remaining tiers are provisional estimates.
- She markets finished cakes through Instagram, Facebook and WhatsApp.
- Owner prefers speaking order details rather than typing. The app should make bilingual voice entry prominent, with a reliable manual fallback. The primary reminder is confirmed for 6 PM on the preceding evening (Asia/Kolkata).

### Goals

1. Never silently lose an upcoming confirmed order or special requirement.
2. Make entering a phone order genuinely faster than using Notes.
3. Provide customers confidence about the baker's style, pricing and how to inquire.
4. Keep owner-facing screens approachable, English-first, bilingual for voice and optimized for her Android phone.
5. Build a reliable single-bakery product before considering a multi-tenant platform.

### Non-goals for initial launch

Online checkout, deposits, advance payments, balance tracking, automatic final pricing for bespoke cakes, auto-confirmation, customer login, live social media inbox synchronization, inventory accounting, food safety recommendations, AI-generated portfolio photographs, automated social publishing, full offline synchronization and multi-bakery support.

## 2. Users and core journeys

**Owner:** a busy home baker who values personal conversations and needs a low-friction way to document and remember orders.
**Customer:** someone finding the bakery through social media or a recommendation, browsing for inspiration and seeking a cake for a particular event.

### A. Existing phone or WhatsApp order

Owner receives order → taps New order → looks up or creates a customer → enters or dictates one or more cakes → reviews date, fulfillment method, each cake, price and special instructions → saves as draft or confirmed → order-level reminder schedule is created → checks off requirements and prepared cakes → marks overall order complete after pickup or delivery. A final price is optional at confirmation.

### B. Customer website inquiry

Social profile link → browse genuine cake photos → choose “Request a cake like this” or a general inquiry → submit occasion, requested date, size, preferences and contact details → owner receives inquiry → owner discusses availability and price → owner alone confirms order. Customers may also call or open WhatsApp directly.

### C. Morning and urgent-order review

Owner opens Today → sees overdue, due today, next day, and new inquiries → reviews required items and special instructions → marks order progress → checks alerts off. Same-day orders are prominent immediately; they never wait for a morning reminder.

## 3. Prioritized product requirements

| ID | Priority | Requirement | Acceptance criteria |
|---|---|---|---|
| R01 | P0 | Quick manual order entry | Search reusable customers by name or phone; save one order containing one or more cakes. Each cake has its own details, requirements, references, price and preparation checkbox. A draft may omit date; confirmation requires explicit date and customer. Weight and price can remain pending. Recover unsaved local drafts and distinguish them from saved orders. |
| R02 | P0 | Today screen and agenda | Shows overdue, due today, tomorrow, upcoming and new inquiries in local chronological order. Confirmed orders remain visible until completed or cancelled. Same-day orders immediately appear at the top of due-today work. |
| R03 | P0 | Reliable reminders | Create one order-level preceding-evening reminder at 6 PM Asia/Kolkata, summarizing all cakes; handle late or same-day orders immediately. Optional day-of reminder is off by default. Alerts use a verified delivery channel independent of the app being open, with in-app alerts and delivery status. Rescheduling/cancellation updates pending alerts; acknowledgement does not mark orders complete. |
| R04 | P0 | Special requirements checklist | Per-cake free text, required items, exact message, private design references, dietary requests as supplied and unresolved questions. Edit requirement rows in place; preserve unrelated rows and completion states. Show open items on Today. Cake preparation and overall fulfillment have independent completion states. Never infer dietary safety. |
| R05 | P0 | Editable rate card and quote | Owner configures size × customization tiers in INR, sees suggested base price, adjusts or overrides individual cake prices, and saves historical quote snapshots. Unknown prices display Price pending; order total is pending until all cake prices are known. Pickup or delivery; ₹100 default delivery fee, editable, separately displayed, with delivery address when relevant. Rate changes never silently alter saved quotes. |
| R06 | P0 | Private owner workspace | Authenticated owner can add, edit, confirm, reschedule, cancel, complete and search orders; public users have no access to other customer records. |
| R07 | P0 | Mobile-first branded storefront | Home, real cake gallery, price examples or starting prices after approval, inquiry page, and call/WhatsApp links work at common phone widths. Owner approves all published content and pictures. |
| R08 | P0 | Customer inquiry | Form captures name, phone, requested date, occasion, cake preferences, notes and optional reference photo. Successful submission creates an unread inquiry and owner notification. Marking reviewed never confirms it. Display submission success and pending availability/quote; no automated customer email or confirmation. |
| R09 | P0 | Gallery publishing | Owner uploads a genuine cake photo, caption, category and optionally flavour. Preview then publish/unpublish. Never publish customer name, contact, event details or personal photo without permission. |
| R10 | P0 | English-first owner usability | All interface text in plain English; Hindi and English speech supported in the voice feature. Large controls, visible due dates and quick entry without excessive required fields. |
| R11 | P0 prototype / P1 integration | Bilingual voice-to-order draft | Early technical prototype with prominent voice entry. Owner records her own summary. Support Hindi, English and Hinglish, multiple cakes and delivery details. Preserve transcript and exact inscriptions, resolve relative dates for review, highlight uncertainty and omit unknown values. Owner reviews before confirming. Compare with Notes and manual entry. Production AI integration follows M1. |
| R12 | P1 | Consolidated preparation checklist | Today view groups open requirements by order. Optional ingredient/decor shopping overview groups explicitly entered items; does not invent quantities or requirements. |
| R13 | P1 | Backup/export | Export current orders to CSV with restricted owner access; document recovery and backups. |
| R14 | P2 | Availability soft warnings | Warn owner about same-date workload based on configurable capacity, without imposing automatic rejections. |
| R15 | P2 | Caption assistance | Draft a caption from owner-approved cake details and image metadata; copy for social posting, never auto-publish. |

P0 = launch essentials. Early voice feasibility is prioritized; production integration follows the authorized M1 phase. P1 = follow-up after the core pilot. P2 = only if useful.

## 4. Interface requirements

### Owner mobile workspace

Navigation: Today, Orders, New order, Gallery. Use simple English labels such as “Tomorrow's orders” and “Preparation left”. No Hindi UI toggle is required. Offer Hindi and English speech through the same voice button.

Today screen:
- Urgent and overdue orders, then Today and Tomorrow.
- Each card shows date/time (if specified), customer, cake count and summaries, price/Price pending, fulfillment method, status and unresolved requirements count. Unread inquiries and outstanding preparation requirements are visible.
- One prominent add-order action and prominent voice entry as the prototype becomes available.
- Tap an order for full details; do not overload main screen with analytics.
- Owner can tap phone/WhatsApp to contact customers, without automatic sending.

Order details:
- Reusable customer, date and optional fulfillment time, occasion, pickup/delivery, delivery address and fee, and order total.
- Each cake has its own flavour, weight, price, design, inscription, private reference images, notes and preparation checkbox.
- Per-cake ingredient, decoration, requirement and question checklist; edit individual requirements without duplicating or resetting unrelated rows.
- Separate preparation completion and overall fulfillment status, reminder schedule, edit/reschedule and cancellation actions.

### Customer storefront

- Warm, image-led responsive design using only the baker's authentic work.
- Homepage with service area, featured cakes, trust and clear request/contact actions.
- Gallery filters by occasion/style where enough real photos exist.
- Rate guide with verified starting prices; explain that extras, sizes and bespoke design may vary.
- Short inquiry with optional reference image; no mandatory account.
- Accessible labels, legible text, compressed images, and meaningful alternative text.
- Confirmation message after successful submission; no false booking or guaranteed quote.

## 5. Business rules and data

**Order state:** draft or inquiry → confirmed → preparing → ready → completed; cancelled from any open state. Overdue is derived from due date/time and incomplete status, not a separate permanent state. Allow reschedule with explicit date confirmation.

**Customer:** id, name, phone, created_at, updated_at. One customer may have many orders; searchable by name and normalized phone. Owner chooses whether to reuse a match.

**Order fields:** id, customer_id, source, requested date, confirmed due date, optional fulfillment time, occasion, fulfillment method (pickup/delivery), delivery address, delivery fee (default ₹100 when delivery), status, inquiry reviewed_at, revision, original transcript, created_at, updated_at. Confirmation requires date, customer and at least one cake. Overall completion represents fulfilled pickup/delivery. Cake preparation completion is independent.

**Cake item:** id, order_id, flavour, weight_kg, design/style, inscription, special notes, customization tier, base price snapshot, adjustment/override, nullable agreed price, prepared flag, sort order. Order total is derived from cake prices and delivery fee; any unknown cake price makes the total pending. Use precise INR amounts (integer paise). No payment or deposit fields.

**Checklist item:** cake item id, label, type (ingredient/decoration/requirement/question), done, optional owner note. Use stable row IDs for in-place edits. Save raw owner notes in addition to checklists. Each cake may also have multiple privately stored reference images.

**Rate card:** weight, tier, base_price_inr, active; price snapshot per cake, optional adjustment and override reason.
Proposed seed rate card (INR; editable starting prices, not firm quotes):

| Weight | Simple | Standard customization | Special / elaborate design |
|---|---:|---:|---:|
| 0.5 kg | ₹500 | ₹800 | ₹1,000+ |
| 1 kg | ₹1,200 | ₹1,400 | ₹1,500+ |
| 1.5 kg | ₹1,800 | ₹2,100 | ₹2,400+ |
| 2 kg | ₹2,400 | ₹2,800 | ₹3,000+ |

Owner-supplied anchors: ₹500 for simple 0.5 kg, ₹800 customized (weight assumed), ₹1,200 for 1 kg (simple tier assumed), ₹1,500+ for special 1 kg. Other entries are developer estimates, not actual bakery prices. Confirm availability of sizes, customization boundaries and all rates before public publication. Special designs are quote-based with a suggested starting price; never auto-confirm the final price. Store each agreed quote independently. Do not extrapolate unlisted sizes automatically.

**Reminder:** order id, reminder kind (preceding evening, urgent, inquiry, optional day-of/pickup), scheduled_at, delivery channel, state, provider acceptance, acknowledgement, error/retry count, schedule revision, idempotency key. Store exact date and optional time separately in confirmed Asia/Kolkata timezone. Keep customer pricing in INR. Aggregate multiple cakes in one order-level alert.

**Gallery item:** owner-approved photo, caption, category, optional public price context, published flag.
**Settings:** time zone, reminder times/channels, optional voice preferences, bakery brand and contact details.

### Reminder behavior (preceding evening 6 PM confirmed; channel to validate)

- Day before at 6 PM Asia/Kolkata: review tomorrow's cake details and required items. This is the primary reminder.
- New storefront inquiries trigger an owner notification and remain unread until explicitly reviewed.
- Day-of reminder is off by default; outstanding cakes remain on Today. Owner can opt in if needed.
- For a newly confirmed same-day order, or an order confirmed after its preceding-evening reminder time, immediately show an urgent card and enqueue an alert. If an earlier scheduled alert is in the past, do not silently drop the order.
- Optional pickup reminder, off by default, when pickup time is set, e.g., 2 hours beforehand, if still in the future.
- Reschedules invalidate prior pending reminders and generate new ones. Completed/cancelled orders stop pending notices. A failed alert remains visible with retry/fallback. Provider acceptance is separate from device display and owner acknowledgement.
- Start with one delivery channel the owner will reliably see. Validate on her own device with the app closed and screen locked before launch. Android is the known target. First prototype an opt-in web push / installable web-app notification and test it on her actual Android device with screen locked, app closed and battery settings unchanged. An owner-approved calendar alert is a fallback candidate if push is unreliable; SMS or messaging service is optional only if justified. In-app notices alone are insufficient. Channel choice depends on device/browser permissions, delivery reliability, ongoing cost and provider constraints.
- A daily summary may reduce alert fatigue. Do not mark an order completed simply because a reminder was acknowledged.

### Voice example (Hindi; English and mixed-language input also supported)

Owner says: “कल शाम पाँच बजे रिया के लिए आधा किलो चॉकलेट केक, पिंक फ्लावर चाहिए, आठ सौ रुपये, हैप्पी बर्थडे रिया लिखना है।”

Draft extracts customer Riya, tentative relative date resolved against the owner's local time at recording, 5 PM, 0.5 kg, chocolate, pink flowers, ₹800, inscription “Happy Birthday Riya”. Display an absolute date in review. The quote and confirmation state require owner approval.

If the recording says “Friday”, “next week”, “same as last time” or gives conflicting dates/details, ask the owner to clarify. Handle Devanagari, English and code-switching; normalize structured labels to English while preserving exact customer wording for inscriptions and requirements. Retain original transcript privately so the owner can check extraction, and delete audio after processing unless owner chooses retention. Use manual entry if recognition fails. Do not record customer phone calls.

## 6. Architecture and implementation plan

Confirmed stack: Next.js + TypeScript + Tailwind, mobile-first PWA, Supabase Postgres/Auth/private storage, managed scheduled jobs and verified notification channel. Use one application, server-side secrets, database constraints and Row Level Security, authenticated server validation, atomic order/reminder updates, stable IDs, duplicate submission prevention, controlled public intake and uploads. Local unsaved draft recovery is distinct from persisted orders; no full offline sync. Use HTTPS and owner-approved retention. Document access recovery, backups and restore, cost and commercial plan limits before any paid services. See IMPLEMENTATION_PLAN.md for revised tasks and gates.

No AI is required to make reminder scheduling, pricing or status transitions work. Keep those deterministic and testable. Treat the AI output as untrusted draft data.

Order model is the source of truth. Server validates order changes and updates reminder records together; worker claims due reminders with a unique idempotency key and logs outcomes. Prefer a transactional outbox or comparable atomic pattern so failed notifications do not corrupt the order.

### Revised build sequence (active developer hours; estimates from v0.2 require revision for expanded model)

| Step | Work / exit criterion | Hours |
|---|---|---:|
| 0 | Validate last 5–10 orders, rates, device, reminder habits; sketch Today/order entry and storefront | 1–2 |
| 1 | Initialize app, migrations, auth, relational customer/order/cake workflow, Today, preparation, pending pricing and delivery fees; build minimal PWA/Web Push test | Re-estimate |
| 2 | Verify closed-app/locked Android push; complete scheduled worker, retry, stale-reminder handling and delivery status; early voice feasibility prototype | Re-estimate |
| 3 | Complete rate card, private reference upload UI, reminder history, order workflow and voice draft evaluation | Re-estimate |
| 4 | Build customer gallery, pricing/contact, inquiry and owner publishing | 4–7 |
| 5 | Device testing, accessibility, security, deployment and owner handoff | 3–5 |
| 6 | Production Hindi/English voice draft, review, extraction tests, privacy handling and fallback | Re-estimate |

These are planning ranges for a developer already comfortable with React and basic databases, using Codex in small tasks. External notification setup, provider credentials, image collection, owner feedback and bug fixes may extend calendar time. Plan 1–2 weeks part-time and a one-week real-use pilot; do not promise a fully polished product in a day. Costs depend on hosting, reminder and AI providers; confirm recurring budget before enabling paid services.

## 7. Testing and launch gates

- Confirm a new same-day order and a next-day order booked after the evening reminder time; ensure both appear immediately and receive the configured alert.
- Enter tomorrow's order; confirm correct reminder schedule and time zone; verify delivery on actual phone while app closed.
- Move order to a new date; old reminders no longer fire, new ones do.
- Complete/cancel; pending reminders stop; history remains.
- Simulate provider failure and retries; no duplicate alert sends from repeated jobs where provider supports idempotency; status truthful.
- Unknown pickup time is blank, not invented. Test date changes around midnight and relative Hindi date terms.
- Quote override is retained; editing rate card does not change old orders.
- Save and recover special request and private reference photograph; check checklist state survives reload.
- Website customer submits inquiry; no automatic confirmation; owner sees it.
- Logged-out/other users cannot access owner records, private images, or customer contact data.
- Try Hindi, English and mixed-language notes, unclear flavour/date/price and speech failures; draft flags uncertainty and requires review. Verify exact inscriptions are preserved.
- Test on owner's actual phone with small screens, poor connectivity, readable text and error handling. Show saving failures and retain unsaved form input where safe.
- Owner independently enters an order, edits date, checks requirement list, receives alert and marks cake done.
- Confirm all images/rates/contact details and owner-approved privacy notice before public launch.

### Pilot goals (targets, not measured results)

- All pilot confirmed orders have explicit dates; track whether any become missed due to reminders.
- 100% of test reminder sends have an observable delivery outcome (sent, failed, or fallback); verify owner actually notices alerts.
- Median manual entry target under 60 seconds; voice draft target under 45 seconds including review, compare with baseline Notes entry.
- Zero known loss of customer-stated requirements in test cases; track omitted items reported by owner during pilot.
- Owner can run the workflow for one week without developer help; collect short feedback on what to simplify.
- Customer inquiries convert to owner-reviewed records; collect feedback before interpreting conversion rates.

Do not claim impact on a resume until measured.

## 8. Open decisions for owner sign-off

- Bakery brand, city/service area, contact channels, real cake photos, public pricing and delivery area/address practices. Pickup and delivery are confirmed methods.
- Android phone confirmed; 6 PM Asia/Kolkata reminder confirmed. Test actual browser, permissions and locked/closed-app delivery before choosing channel.
- Confirmed: English UI with Hindi, English and Hinglish voice entry.
- Approve or correct estimated rate card, customization boundaries, sizes and add-ons before publishing. Prices may remain pending; delivery fee default ₹100, override permitted. No payment tracking.
- Whether pickup time is usually known; how to handle dates awaiting confirmation and same-day requests.
- Which checklist categories are useful; preceding-evening prep reminder confirmed; optional pickup/day-of alerts stay off unless requested. Same-day urgent handling remains essential.
- Owner authorization for photos and customer data; retention/export needs and recurring budget.
- Whether she has a Google/Apple calendar and would consent to calendar integration if selected.

## 9. Authorized implementation phase

The owner has conditionally approved M0 and M1 and the early push feasibility prototype. The updated [implementation plan](IMPLEMENTATION_PLAN.md) is authoritative for detailed milestone gates. Use synthetic names, phone placeholders and data exclusively. Preserve manual order entry as the underlying foundation with reusable customer records, multi-cake orders, per-cake preparation and requirements, pricing pending, delivery fee, draft recovery and private auth/access control. Initialize migrations and the application, implement deterministic rules and a minimal opt-in PWA notification test. Test locked-screen/closed-app delivery on the actual owner's device as soon as a test project and device are available.

Stop at the end of the authorized phase. Document setup, tests, costs, data model decisions, unresolved assumptions and next tasks. Automatic scheduled reminder dispatch, the early bilingual voice feasibility experiment, reference upload and rate editing follow in subsequent milestones. Full storefront, production AI, payments, inventory, analytics and real customer data require their relevant milestone approval. The complete P0 pilot only begins after actual phone reminder delivery and access/recovery tests pass.

