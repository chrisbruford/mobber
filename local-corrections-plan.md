# Local transcript corrections

## Outcome

An operator can invite Qwen 3.5 9B to check recent speech on this Mac, carry on recording and review a short queue when there is a natural pause. The room sees only the board. An operator who leaves corrections off needs no model or extra service. Model comparisons are deferred.

## Implementation order

1. **Bound the evidence.** Build a snapshot of the last three minutes of numbered turns with a size limit. Pair plausible mishearings with similar sounding terms from other lines, protected vocabulary or accepted corrections. Include new evidence about an older line. Reject ambiguous spans, changes to protected words, numbers, negation and commitments. Keep these rules independent of Vue and test them with fictional examples.
2. **Constrain inference.** Use a private loopback Ollama process only on demand, with cloud disabled, a fixed installed Qwen model and no downloads. Give it quoted data separately from the instructions. It may choose candidate IDs or abstain. Validate choices and never accept generated replacement text. Include examples of names, comparisons and jokes that should be left alone. Keep the model separate from speech and Claude.
3. **Prioritise recording.** Default off, remember the setting for this session in this browser. Check new material about once a minute, with an explicit check for a paused discussion. Combine work while busy. Skip when speech is pending or macOS reports pressure. Limit requests to one, cancel on disable or session change, release the private runner and make failure recoverable. Show state, model, time and memory pressure where available.
4. **Review privately.** Put a switch and queue count next to recording. Show the original, proposed wording, time, supporting evidence and context. Allow accept, edit, dismiss, reject this pair, protect a term and undo. Revalidate the target and evidence before applying. Preserve original wording, line IDs, attribution, time, sent snapshots and both Markdown exports. No automatic edits, checkpoints, decisions or projection.
5. **Remember feedback locally.** Keep dismissals specific to a line. Use confirmed short substitutions and manual corrections as candidates, never as automatic replacements. Allow explicit protected terms and blocked pairs. Default to session memory. Offer an explicit choice to share vocabulary and preferences with a named project or a personal dictionary on this browser. Keep full passages out of the shared dictionary. Allow inspection, correction and removal.
6. **Verify and document.** Exercise old and independent sessions, stale replies, keyboard review, cancellation, retry, missing Ollama, pressure, persistence, privacy and exports. Run the tests, type check, production build, isolated operator and projector checks and a local Qwen smoke test with fictional text. Document setup and limitations.

## How to judge the trial

Count useful suggestions, missed errors and false changes separately on a fresh, independently checked workshop. Aim for at least 90% useful suggestions. A small scripted test checks behaviour but cannot establish that rate. Track speech queue depth, P95 real-time factor and memory pressure in a sustained two-input rehearsal before recommending unattended operation. Stop inference if transcription is falling behind. Keep recordings, private suggestions and real meeting text out of Git.

## Implementation and verification

The first implementation follows the six steps above. See [setup and operator instructions](README.md#5-enable-local-transcript-corrections-optional). The browser proposes up to six options and the private model scores their target and evidence excerpts. It can only select existing options. Mobber displays at most three new suggestions per check, with one pending change per line. Larger rewrites and disputed numbers remain in the manual transcript editor.

- `pnpm test` covers candidate selection, rejected pairs, membership of the evidence window, stale wording, constrained responses and transcript boundaries.
- `pnpm test:design` uses fictional responses to check the switch, review, undo, retry, cancellation, project isolation and projector privacy.
- A local server rehearsal with Qwen exercised request validation, an actual suggestion, single-flight handling and cancellation. The workshop replay used to refine the rules recovered the two known good examples and excluded the seven previously identified bad substitutions. Qwen selected every remaining candidate. The filter may account for most of the improvement.

Still open for evaluation are the independent accuracy target, a direct comparison with the filter alone, and a sustained two-input rehearsal with the integrated feature. The earlier five-minute measurements used a different prompt and a separate text stream. No alternative model is part of this trial.
