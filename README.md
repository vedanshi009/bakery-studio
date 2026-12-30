# Cakewalk Studio

*A little less admin, a little more baking.*

Cakewalk Studio is the private workspace for Cakewalk, a home bakery. It brings orders, customer requests, preparation tasks and payments together in one place.

An order might start in a chat, change over a phone call and end up on a handwritten list. Cakewalk Studio gives the baker a place to check what was promised, what is due and how much is still owed.

## What it does

- **Voice capture:** Record orders and tasks in Hindi, English or Hinglish. Review each suggestion, fill in missing details and choose what to save.
- **Daily workspace:** Organizes upcoming orders, overdue work, inquiries and preparation tasks.
- **Order management:** Reuse customer details, track requirements and prices for each cake, and arrange pickup or delivery for the order.
- **Payment tracking:** Record partial payments, check outstanding balances, flag cash on delivery and correct receipts while keeping their history.
- **Reminders:** Subscribe a device to Web Push and send a test notification from Settings. Scheduled reminders are disabled pending phone verification.
- **Mobile and desktop:** Install Cakewalk Studio as a web app on supported devices.

## Under the hood

| Layer | Technology |
|---|---|
| Application | Next.js, React, TypeScript |
| Interface | Tailwind CSS, Progressive Web App |
| Database & authentication | Supabase, PostgreSQL |
| AI | Gemini, structured multimodal extraction |
| Cloud infrastructure | AWS Lambda, EventBridge Scheduler, AWS SAM |
| Notifications | Web Push, VAPID, Service Workers |
| Testing | Vitest, Playwright, PGlite |

## System architecture

The baker reviews each voice proposal before saving. PostgreSQL saves an order and its cakes together, checks revisions for conflicting edits and stores amounts in integer paise. Receipt request IDs protect payment retries. See the [architecture guide](docs/ARCHITECTURE.md) for the data model, security boundaries and delivery trade-offs.


```mermaid
flowchart TD
    A[Mobile / Desktop PWA] --> B[Next.js Application]
    B --> C[Supabase Auth & PostgreSQL]
    B -->|Voice notes| D[Gemini AI]

    E[EventBridge Scheduler] -. disabled .-> F[AWS Lambda]
    F -->|Reminder functions| C
    F --> G[Web Push]
    G --> A
```

## Getting started

Use Node.js 22 or later and npm. You need a Supabase project for sign-in.

```bash
git clone https://github.com/vedanshi009/bakery-studio.git
cd bakery-studio
npm ci
```

Copy [`.env.example`](.env.example) to `.env.local`. Follow the [setup guide](docs/operations.md#local-setup) to prepare Supabase, create the owner account and configure voice capture or Web Push.

```bash
npm run dev
```

Open `http://localhost:3000`.

## Quality & verification

Vitest covers application rules and database behavior using PGlite. Playwright covers browser workflows. See the [test guide](docs/operations.md#tests) for commands and test account setup.

The last local run skipped three opt-in live provider tests.

- 133 automated tests passed.
- Six responsive layout cases passed.
- TypeScript, ESLint and the Next.js production build passed.
- The reminder worker built successfully with AWS SAM.

## Project status

Cakewalk Studio is being prepared for a pilot at Cakewalk.

The Node.js 24 reminder worker is deployed. A manual invocation completed with zero reminders claimed. The next step is to verify delivery on a subscribed phone before enabling scheduled notifications.

## Documentation

- [Product requirements](Bakery_PRD.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Original implementation plan (superseded)](docs/archive/IMPLEMENTATION_PLAN.md)
- [Setup, migrations and recovery](docs/operations.md)
- [Voice capture](docs/voice-capture.md)
- [Reminder worker](docs/reminder-worker.md)
