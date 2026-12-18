# Local transcript corrections

## Outcome

An operator can invite Qwen 3.5 9B to check recent speech on this Mac, carry on recording and review a short queue when there is a natural pause. The room sees only the board. An operator who leaves corrections off needs no model or extra service. Model comparisons are deferred.

## Implementation order

1. **Collect evidence.** Give Qwen the latest three minutes of numbered speech and a bounded selection of dictionary entries and feedback. Prioritise rules mentioned in this batch. Keep the complete set of protected terms and rejections in Mobber.
2. **Ask Qwen to find mishearings.** Use the private loopback Ollama process with cloud disabled, a fixed installed model and no downloads. Separate instructions from quoted data. Include an example with a two-word recognition error, a replacement and a citation. Qwen returns at most three proposed edits. Validate each against the snapshot and the live session.
3. **Prioritise recording.** Default off, remember the setting for this session in this browser. Check new material about once a minute, with an explicit check for a paused discussion. Combine work while busy. Skip when speech is pending or macOS reports pressure. Limit requests to one, cancel on disable or session change, release the private runner and make failure recoverable. Show state, model, time and memory pressure where available.
4. **Review privately.** Put a switch and queue count next to recording. Show the original, proposed wording, time, supporting evidence and context. Allow accept, edit, dismiss, reject this pair, protect a term and undo. Revalidate the target and evidence before applying. Preserve original wording, line IDs, attribution, time, sent snapshots and both Markdown exports. No automatic edits, checkpoints, decisions or projection.
5. **Remember feedback locally.** Keep dismissals specific to a line. Use accepted and manual corrections as spelling preferences. A new preference or protected name can trigger a focused review of earlier lines. Allow explicit protected terms and blocked pairs. Default to session memory. Offer an explicit choice to share vocabulary and preferences with a named project or a personal dictionary on this browser. Keep full passages out of the shared dictionary. Allow inspection, correction and removal.
6. **Verify and document.** Exercise old and independent sessions, stale replies, keyboard review, cancellation, retry, missing Ollama, pressure, persistence, privacy and exports. Run the tests, type check, production build, isolated operator and projector checks and a local Qwen smoke test with fictional text. Document setup and limitations.

## How to judge the trial

Count useful suggestions, missed errors and false changes separately on a fresh, independently checked workshop. Aim for at least 90% useful suggestions. A small scripted test checks behaviour but cannot establish that rate. Track speech queue depth, P95 real-time factor and memory pressure in a sustained two-input rehearsal before recommending unattended operation. Stop inference if transcription is falling behind. Keep recordings, private suggestions and real meeting text out of Git.

## Implementation and verification

See the [operator instructions](README.md#5-enable-local-transcript-corrections-optional). Qwen discovers possible mishearings directly. Mobber keeps the target and evidence excerpts from the numbered snapshot. A replacement must occur as a complete term in a different cited line or be an exact operator-supplied spelling. Explicit rejections also block the same edit quoted as a longer phrase.

**Second check.** For a transcript citation, Mobber asks Qwen to read just the two lines again if both were already checked or the replacement spelling is absent from the supplied dictionary. It withholds the proposed edit and dictionary. The target, replacement and citation must match exactly on both passes. Mobber skips an identical second request. A late dictionary suggestion requires an exact, unambiguous correction previously supplied by the operator. A saved preference alone never creates a suggestion.

**Repeated phrases.** Normally the target must appear once. When Qwen proposes an exact saved pair from the dictionary, the operator can select individual occurrences on the same line. None are selected by default. A protected or blocked occurrence prevents the entire suggestion. Accept and undo each operate on one clip.

**Earlier speech.** Each newly confirmed term gets a cursor into the existing session. If the dictionary already knew the name, only the newly approved pair can come back from that historical check. A new spelling allows Qwen to find other variants. After the recent check, an enabled session can check one earlier batch for that term, moving backwards towards the beginning over subsequent checks. The two cursors advance independently on completed responses. Pending speech takes priority. Switching dictionaries clears the queue and lookbacks. Disabling cancels inference and preserves reviewable items.

**Context and memory.** The private runner uses an 8,192-token window. A conservative byte budget covers the serialized transcript and rules, with room for the instructions, 384 output tokens and 256 extra tokens for formatting and headroom. Check the actual loaded context and reject incomplete responses. In local replays, retained prefixes grew across requests even with a bounded context. Unload the model after 16 successful checks or on memory pressure, and stop the private server on idle, session change or disable.

**Checks.** Run `pnpm test` for quotation and evidence checks, blocked edits, old sessions, cursor progress, retries and export boundaries. Run `pnpm build` for types and the production bundle. Use `pnpm test:design` for keyboard operation, review, undo, isolation, cancellation and projector privacy.

The workshop used to develop the prompts cannot establish accuracy on unseen meetings. Test on another recording with real operator decisions and rehearse alongside two live audio inputs before recommending unattended use. Alternative models remain out of scope for this trial.
