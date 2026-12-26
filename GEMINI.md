# Cakewalk — Project Context

## Product

Cakewalk is a private, mobile-first bakery management application for a real home bakery owner in India.

The owner primarily uses an Android phone, receives orders through WhatsApp and phone calls, and needs help remembering orders, customer requirements, preparation tasks and payments.

The interface is in English. Future voice capture must support Hindi, English and mixed Hindi-English speech.

Prioritize simplicity, reliability, accessibility and minimal data entry.

## Technology stack

- Next.js 16, App Router
- React and TypeScript
- Tailwind CSS 4
- Supabase PostgreSQL and authentication
- Zod validation
- Vitest and Playwright
- Progressive Web App
- Windows development environment with PowerShell

## Architecture and conventions

- Owner-only authenticated application.
- Preserve Supabase row-level security.
- Use server components for server-side data retrieval.
- Use client components only where interactivity is necessary.
- Use server actions for mutations.
- Validate inputs with Zod.
- Store monetary amounts as integer paise.
- Use Asia/Kolkata as the bakery's business timezone.
- Preserve date-only values as YYYY-MM-DD strings.
- Prefer existing utilities and components over duplication.
- Do not expose secrets or inspect .env.local unless explicitly authorized.

## Current implementation

Implemented:

- Authentication and owner authorization
- Customer management
- Order creation and editing
- Multiple cakes per order
- Per-cake preparation checklists
- Order scheduling and status management
- Draft recovery
- Reminder infrastructure and web push
- Manual payment tracking, including partial payments, COD, corrections and payment history
- Standalone tasks with optional notes, due dates and importance
- Task creation, editing, completion, reopening and deletion
- Today dashboard integration for relevant incomplete tasks

The latest milestone is standalone task management. TypeScript and the production build have passed. Inspect the repository and test results rather than assuming all tests have passed.

## Design direction

- Raspberry: #E31C72
- Turquoise: #00968C
- Warm ivory backgrounds
- Warm near-black dark mode
- Fraunces for expressive headings
- Clean, readable interface typography
- Bakery-inspired rosette and scalloped decorative details

Final visual redesign is planned for later. Do not redesign the entire application while implementing functional features.

## Planned navigation

- Today
- Orders
- Calendar
- Tasks
- Payments

New Order should be an action rather than a permanent navigation destination. Settings should remain secondary.

## Upcoming milestones

1. Calendar
2. Dedicated payments dashboard
3. Bilingual voice capture
4. Consistent UI redesign and dark mode
5. Deployment and real-user testing

## Engineering workflow

Before implementing a feature:

1. Inspect the relevant existing files.
2. Explain the proposed architecture and affected files.
3. Identify edge cases and acceptance criteria.
4. Wait for approval before substantial changes.

During implementation:

- Make small, focused changes.
- Avoid unrelated refactoring.
- Do not install dependencies unnecessarily.
- Do not change existing database schemas unless required.
- Preserve existing working functionality.
- Do not commit or push without approval.

After implementation:

- Run relevant unit tests.
- Run TypeScript checks and lint.
- Run a production build for completed milestones.
- Summarize changes, tests, assumptions and remaining risks.

## Developer learning goals

The developer is a Computer Science undergraduate learning TypeScript and full-stack engineering through this project.

Explain important architectural decisions, unfamiliar TypeScript concepts and failure cases. Do not merely generate code without explaining consequential decisions.

The goal is a production-quality portfolio project and a genuinely useful application for the bakery owner, not just a hackathon demonstration.