<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Supabase migration deployment

The initial hosted `cakewalk-dev` schema was manually applied through the SQL Editor on December 21, 2026, as recorded in docs/operations.md. Treat `supabase/migrations/202612200001_core.sql` and its version `202612200001` as the canonical baseline. Full hosted schema comparison and migration history reconciliation remain pending.

Before any remote CLI migration push or automated migration deployment to this project, follow [the manual migration and future CLI reconciliation procedure in docs/operations.md](docs/operations.md#manual-migration-and-future-cli-reconciliation). Verify the target project, actual schema and grants, reconcile the existing version in remote history if needed, and review `supabase db push --remote --dry-run`. Preserve the baseline migration and avoid duplicate schema migrations. Use the official CLI version-appropriate remote target flags.
