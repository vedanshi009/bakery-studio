# Workspace update (first pass)

- Existing order payment summary appears before editable details; payment entry and receipt history disclose on demand. Existing payment actions and recovery remain unchanged.
- Cake summaries disclose the existing editor; new/voice cakes and incomplete cakes start expanded. Voice excerpt is labelled as such rather than claiming to be the full transcript.
- Payments navigation groups existing server-authorized payment summaries by customer ID, not name. Unknown customers stay separate. Uses existing outstanding semantics; pending prices remain visible. No database migration.
- Extraction prompts request English fields, verbatim excerpts, no redundant eggless requirements and warnings for spoken advances. These are prompt changes, not guaranteed output or structured payment suggestions. No automatic payment writes.
- Design first pass uses the PDF raspberry/teal accents. Full approved typography, dark mode, customer profile route, view/edit separation and structured payment suggestions are not implemented.

Verification: TypeScript parser syntax check only. Dependency installation was unavailable in the offline cache, so run lint, typecheck, unit tests and mobile browser checks locally. No live API or database calls performed.
