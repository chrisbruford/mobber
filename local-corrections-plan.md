# Transcript corrections

[Operator setup](README.md#5-enable-transcript-corrections-optional) · [Current workflow and architecture](docs/corrections.md) · [Model discovery](docs/README.md#adding-a-model)

## Outcome

An operator can check transcript lines with an installed Ollama model on this Mac or choose a Claude model through the signed-in subscription. The room sees only the board. Corrections start off, with Qwen 3.5 9B selected. An operator who leaves them off needs no model or extra service.

**Remote requests.** Choosing a model sends nothing. The operator can ask once about recent speech or invite Claude to check every minute, including earlier batches. The latter permission lives in the current view and expires on reload, session change, model change or dictionary switch. Remote checks send numbered text, selected terms and feedback. Follow-ups may include a proposed change. They have no tools, use no checkpoint history and never mark lines as sent to a checkpoint. No model silently falls back to another provider.

## Original local implementation order

1. **Collect evidence.** Give Qwen the latest three minutes of numbered speech and a bounded selection of dictionary entries and feedback. Prioritise rules mentioned in this batch. Keep the complete set of protected terms and rejections in Mobber.
2. **Ask Qwen to find mishearings.** Use the private loopback Ollama process with cloud disabled, a fixed installed model and no downloads. Separate instructions from quoted data. Include an example with a two-word recognition error, a replacement and a citation. Qwen returns at most three proposed edits. Validate each against the snapshot and the live session.
3. **Prioritise recording.** Default off, remember the setting for this session in this browser. Check new material about once a minute, with an explicit check for a paused discussion. Combine work while busy. Skip when speech is pending or macOS reports pressure. Limit requests to one, cancel on disable or session change, release the private runner and make failure recoverable. Show state, model, time and memory pressure where available.
4. **Review privately.** Put a switch and queue count next to recording. Show the original, proposed wording, time, supporting evidence and context. Allow accept, edit, dismiss, reject this pair, protect a term and undo. Revalidate the target and evidence before applying. Preserve original wording, line IDs, attribution, time, sent snapshots and both Markdown exports. No automatic edits, checkpoints, decisions or projection.
5. **Remember feedback locally.** Keep dismissals specific to a line. Learn spelling preferences from accepted suggestions and explicit dictionary entries. Leave manual transcript edits local to the clip. A new preference or protected name can trigger a focused review of earlier lines. Allow explicit protected terms and blocked pairs. Default to session memory. Offer an explicit choice to share vocabulary and preferences with a named project or a personal dictionary on this browser. Keep full passages out of the shared dictionary. Allow inspection, correction and removal.
6. **Verify and document.** Exercise old and independent sessions, stale replies, keyboard review, cancellation, retry, missing Ollama, pressure, persistence, privacy and exports. Run the tests, type check, production build, isolated operator and projector checks and a local Qwen smoke test with fictional text. Document setup and limitations.

## How to judge the trial

Count useful suggestions, missed errors and false changes separately on a fresh, independently checked workshop. Aim for at least 90% useful suggestions. A small scripted test checks behaviour but cannot establish that rate. Track speech queue depth, P95 real-time factor and memory pressure in a sustained two-input rehearsal before recommending unattended operation. Stop inference if transcription is falling behind. Keep recordings, private suggestions and real meeting text out of Git.

## Implementation and verification

See the [operator instructions](README.md#5-enable-transcript-corrections-optional). The model judges wording and meaning. The prompt asks it to preserve quantities, negatives and decisions. Mobber enforces short, single-line edits, exact target words, current evidence and operator rules. An explicit rejection also blocks an equivalent edit quoted as a longer phrase.

**Evidence.** A source line from the model is a hint. Mobber looks for the proposed term in the supplied lines and checks the dictionary. When neither contains it, the operator sees “Inferred from context”. The operator still decides whether the edit fits the discussion.

**Second reading.** The first request includes relevant dictionary entries. For verification, withhold the answer and dictionary. Give the reader the target line, its neighbours and any supporting line. Skip a redundant short reading, an exact previously accepted pair or an earlier batch focused on a confirmed spelling. A preference alone never generates a suggestion.

- Qwen gets an explicit target line. A citation with different capitalisation can help it interpret the term, but only an exact quotation appears as evidence.
- Claude reads the excerpt independently. If it proposes nothing for the target line, ask it to judge the original suggestion against the excerpt. A competing edit on that line blocks this extra request. The follow-up cannot introduce another edit.
- The two readings must agree on the line and edit. Different quoted spans count only when each occurs once and both produce the identical edited text. For the same span, a replacement may differ in capitalisation unless case is the entire change. A failed request leaves the batch available for retry.

**Repeated phrases.** Review and editing use the same whole-word positions. The operator selects individual occurrences. None are selected by default. A protected or blocked occurrence prevents the entire suggestion. Accept and undo each operate on one clip.

**Earlier speech.** Each newly confirmed term gets a cursor into the existing session. If the dictionary already knew the name, only the newly approved pair can come back from that historical check. A new spelling allows the model to find other variants. After the recent check, an enabled session can check one earlier batch for that term, moving backwards towards the beginning over subsequent checks. The two cursors advance independently on completed responses. Pending speech takes priority. Switching dictionaries clears the queue and lookbacks. Disabling cancels inference and preserves reviewable items.

**Context and memory.** The private runner uses an 8,192-token window. A conservative byte budget covers the serialized transcript and rules, with room for the instructions, 384 output tokens and 256 extra tokens for formatting and headroom. Check the actual loaded context and reject incomplete responses. In local replays, retained prefixes grew across requests even with a bounded context. Unload the model after 16 successful checks or on memory pressure, and stop the private server on idle, session change or disable.

**Checks.** Run `pnpm test` for quotation and evidence checks, blocked edits, old sessions, cursor progress, retries and export boundaries. Run `pnpm build` for types and the production bundle. Use `pnpm test:design` for keyboard operation, review, undo, isolation, cancellation and projector privacy.

## Workshop replay, 19 December 2026

One 1,431-line meeting had two independent transcripts. We used the other transcript as a cross-check and kept it out of inference. We replayed the saved first replies for 117 recent and 12 earlier batches, 12 initial dictionary entries and seven simulated feedback events. We reused existing readings and collected new follow-ups for the changed prompts. We ran the chosen verification through the application code, matched both complete queues and applied each edit on a copy.

The audit covers 15 high-confidence occurrences on 13 lines. The table counts suggestions to review and audited occurrences recovered. One suggestion can correct multiple occurrences. Unlisted suggestions may also be useful.

| Verification | Qwen 3.5 9B queue | Found / 15 | Haiku 5.5 queue | Found / 15 |
| --- | ---: | ---: | ---: | ---: |
| Original exact second reading | 10 | 6 | 14 | 6 |
| Also accept different spans producing identical text | 10 | 6 | 16 | 7 |
| **Selected checks above** | **18** | **6** | **21** | **10** |
| Skip verification for dictionary terms | 32 | 7 | 50 | 10 |
| Skip all second readings | 53 | 7 | 61 | 10 |

The working criterion was to keep the previous useful edits and add no obvious errors on review. I judged 15 of the 18 Qwen suggestions useful and three uncertain. For Haiku I judged 16 useful, four uncertain and one incorrect. That incorrect edit was already present under the original check. Neither model met the 90% target if uncertain suggestions count against it.

Qwen lost a known correction when the focused second reading included the entire recent batch or the dictionary. Simply trusting dictionary spellings admitted unrelated product substitutions. Accepting Claude’s judgement even after a conflicting second reading added one incorrect product change. The selected checks recovered every audited correction eligible after Haiku’s first pass and six of the seven available from Qwen. Improving first-pass recognition is the next opportunity.

Adding the recorded call times within each minute gives an estimated median of 1.0 s for Qwen and 10.1 s for Haiku, with 95th percentiles of 4.4 s and 24.8 s. The selected routes used 194 and 264 calls respectively, including 60 additional judgements for Haiku. These are replay estimates. They exclude live speech contention and the extra sign-in checks in the app.

The workshop used to develop the prompts cannot establish accuracy on unseen meetings. Try a different meeting with independent judgements and two live audio inputs. Other selectable models inherit their provider’s verification and have not been scored with it here. Keep real meeting text, recordings and raw results out of Git.
