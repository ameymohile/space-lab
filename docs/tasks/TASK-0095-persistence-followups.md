# TASK-0095: persistence and dialog follow-ups (CLAUDE-0092 M2, L9–L11; CLAUDE-0093 L3)
Base: e3fe0e0. Sole writer: Claude "persist2". Branch task/0095-persistence-followups, worktree .tools/0095-persistence-followups.
- M2: implement the scenario-v1 "Revision (stored rows)" text: strict name rule on import and on write; stored rows read under the pre-amendment rule, load/export/rename work, names shown in <bdi>; saving again requires a valid name with a clear message. Test with a stored row containing U+200F.
- L9: Delete/Load dialog titles and aria-labels isolate names (<bdi> in visible text; aria strings unaffected but no raw bidi possible).
- L10: a ” inside a name must not cut the status line's <bdi> isolation short (build the status from structured parts, not by re-parsing quotes).
- L11: the error-boundary fallback offers navigation to another lab (LabsNav links or a "Go to the solar system lab" link) besides Reload, so a page failure doesn't force losing the sandbox run.
- CLAUDE-0093 L3: Reset and Load confirmation dialogs say Undo can bring the changes back (only where true per TASK-0085's behaviour).
Files: apps/web/src/persistence/**, apps/web/src/ui/{Library.tsx,bits.tsx,ErrorBoundary.tsx}, the dialog text sites for Reset/Load (App.tsx or ui/*, text only), tests/e2e/{persistence-unit,security,library}.mjs, this file. Don't touch ui/Undo.tsx (TASK-0097) or stars/relativity. Full gate; one commit; no push.
