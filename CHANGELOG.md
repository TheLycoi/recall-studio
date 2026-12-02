# Changelog

## 0.1.32 beta: saved card-edit queue

- Save rapid rewrite instructions before processing them, with one FIFO worker shared across Inbox panes.
- Retain the target card and instruction, suppress duplicate pending clicks, and expose Retry, Cancel and Clear finished controls.
- Keep interrupted requests after restart without automatically repeating paid model calls. Preserve originals, source protections and unsaved drafts.
- Build on 0.1.31 without changing its single-request generation, two editable prompts or checkpoint fix.

## 0.1.31 beta: single-request drafts and reliable checkpoints

- Generate from one highlight with two editable instruction blocks: Best principles and Flashcard writer.
- Use highlight-only answer evidence, retain exact quotes and report unsupported targets as omissions. Human review replaces automatic planning, grading and repair for new generation.
- Acknowledge the committed storage snapshot instead of rejecting it when unrelated newer changes remain dirty. Required saves still refuse skipped or failed writes.
- Preserve existing cards, settings, receipts and historical batches. Retained unknown outcomes require explicit Retry.
- Keep explicit card-rewrite checks and explicit export unchanged.


## 0.1.30 beta: remove unfinished Learn integration and repair failure boundaries

Remove the unfinished LearnHarness pane, its commands, settings controls and
installer. Remove the unsafe direct-copy installer and the obsolete host probe
for retired Verify/rule-learning controls. Saved settings, external LearnHarness
files, shared readers and existing study records are not migrated or deleted.

Reject failed or cancelled CLI runs even if they emitted valid text. DeepSeek
cancellation now releases pending local work without waiting for remote HTTP.
Provider schema errors and unexpected generation failures use fixed diagnostics.

Refuse export when acceptance cannot be saved. Detect conflicting store writes
instead of replacing newer data; preserve unsupported future inbox snapshots.
Validate legacy topic links and Basic field mappings. Bind exports to the accepted
settings and payload, retain completed text-file receipts across partial failures,
and preserve those receipts when an explicit rewrite forks a replacement.

Keep unresolved source concerns through duplicate audit envelopes and refuse
wording rewrites until those concerns are resolved. Reader, writer and grader
prompts, Restore default, one-sentence defaults and bounded split repair remain.

Refresh the Obsidian development-dependency chain. Verification uses synthetic
transports and vaults; it does not measure live-model quality or certify native
Obsidian/Anki behavior. This release does not install itself.

Earlier version notes remain in Git history and GitHub releases.
