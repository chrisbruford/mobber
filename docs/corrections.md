# From a misheard term to a corrected line

[Engineering guide](README.md) · [Set up corrections](../README.md#5-enable-transcript-corrections-optional) · [Audio and speakers](audio.md) · [Checkpoint snapshots](checkpoints.md)

Suppose line 1 reads “Use the retry cue.” Line 2 says “The retry queue is busy.” Mobber can suggest **cue → queue** and show line 2 as evidence. The operator decides whether that spelling makes sense. The speech worker never receives the edit.

## Choose where the text goes

The operator has three independent model settings. [Looking up available models](README.md#adding-a-model) and choosing one send no meeting text. **Local transcription** describes audio processing. Check the shield beside the **correction model** to see whether the text check also runs locally.

| Control | Model | What triggers a request | Context |
| --- | --- | --- | --- |
| Corrections | Installed Ollama tag, initially Qwen 3.5 9B, or an explicit Claude model | Refresh or an enabled timer | A fresh check of numbered excerpts and selected rules |
| Checkpoint | Claude Code default or a selected Claude model | **Send to Claude** | The design, decisions and [selected lines](checkpoints.md#what-goes-into-the-prompt) |
| Ask Claude, shortcuts and follow-ups | Its own Claude default or override | **Send to Claude** | Shares the checkpoint conversation unless the operator starts fresh |

With a remote model selected, the warning under **Corrections** explains where text goes. With the switch off, **Ask Claude now** can still send one recent batch. A single check can require several calls against the subscription.

### When a check runs

- **Refresh** requests the recent window again. For Claude this never includes a separate earlier batch, even if one is waiting.
- **Automatic checks** are off by default. When enabled, [useCorrections.ts](../src/useCorrections.ts) checks about once a minute. New lines take priority. A new spelling or protected term can also trigger a search backwards, one earlier batch per pass. If the spelling was already known, a newly accepted pair narrows the search to that substitution.
- **Pause** stops recording. Checks can continue while paused. The spinner cancels the current check. Turn off the switch to stop the schedule. Model changes also cancel work and turn the switch off. Mobber remembers local scheduling per session. Permission for recurring Claude checks expires on a model, dictionary or session switch, page exit or reload.
- **Speech takes priority.** Checks wait while transcription is pending. If more than one batch is pending during a check, the browser stops it. A failed check leaves the batch available for retry. Open **Corrections** for the reason and use refresh after resolving it. A missing model never triggers a switch to another provider.

## Follow a check

Open [Corrections in the explorer](mobber-c4.html#corrections) from a local checkout. The two model paths are alternatives. Both return proposals to the same private review.

1. **Take a snapshot.** [buildCheck()](../src/corrections.ts) takes up to three minutes back from the latest turn for a recent check. Each batch has up to 48 numbered lines and 16 rules within a 5,900-byte limit. It skips empty lines and lines over 1,200 characters. Typed notes count as lines. The payload includes a progress marker and, for earlier batches, a focus term. It omits audio, speaker metadata, timestamps, design, decisions and conversation history. Names or sensitive details in the text itself can still travel.
2. **Choose one route.** [Node](../server.ts) validates the model against the requested provider and the input against the [correction schema](../inference.ts). `POST /corrections` uses a private loopback Ollama process with cloud disabled. Local checks pause under macOS memory pressure. `POST /corrections/claude` uses [Claude Code](../claude.ts) with tools and session persistence disabled, no resume ID and a check that the selected model appears in the result.
3. **Verify the wording.** The model can propose up to three short edits on different lines. Mobber checks the exact target and looks for the replacement in another line or the dictionary. Otherwise it labels the suggestion **Inferred from context**. When a second reading is needed, the same provider gets the target, its neighbours and any supporting line without the dictionary or proposed answer. If Claude misses the target on that reading, it can get the proposal for a final judgement. A conflicting edit rules that out. See the [verification cases and replay limits](../local-corrections-plan.md#implementation-and-verification).
4. **Check again in the browser.** [canOffer()](../src/corrections.ts) checks the live target, evidence, dismissals and all active rules. A changed target or supporting quote invalidates the suggestion. Completed checks advance their own progress markers. They leave the checkpoint conversation and sent markers alone.

## What a review changes

The [review panel](../src/LocalCorrections.vue) shows one suggestion at a time. For “Wait for my cue, then drain the cue”, select just the second occurrence. None are preselected.

| Action | Effect |
| --- | --- |
| **Accept** | Applies the selected occurrences, optionally after editing the replacement. Records a spelling preference. |
| **Dismiss** | Suppresses this change for this line and wording. |
| **Never suggest this pair** | Blocks that substitution, including equivalent edits quoted with more surrounding words. |
| **Protect** | Preserves the original term. |
| **Undo** | Reverses the last review while available, provided the line still matches. |
| Pencil in the transcript | Edits one clip directly without teaching the dictionary. |

Rules default to **This session only**. Choosing **Personal** or **New project** makes new rules available to other sessions that select the same dictionary in this browser and origin. Session rules still apply. Switching dictionaries clears pending suggestions and earlier checks. Shared dictionaries hold short terms and counts. Selected terms and rules can be included in a remote check.

[applyCorrection()](../src/session.ts) preserves the first wording, line number, timestamp and speaker. The pencil editor can show **Original wording**. If a previous checkpoint included line 1, the next checkpoint or question includes the updated line 1. A pending design edit citing the old text becomes stale. Accepted design revisions, past answers and decisions stay intact.

The session export uses current wording. The design download names the speaker and time behind each item, but omits the transcript. Neither export includes correction history, the queue or dictionaries. The projector receives no correction state. See [projection and exports](checkpoints.md#what-leaves-the-session).

[Correction tests](../test/corrections.test.ts) cover evidence, retries, older sessions and exports. The [browser rehearsal](../test/design.check.ts) uses scripted replies for both providers. It checks the controls and privacy boundaries. Live models can disagree or miss the error entirely. Use the [private correction benchmark](correction-benchmark.md) to add transcripts, record human decisions and compare models on the same cases.
