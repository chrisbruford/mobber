# A local facilitator for Mobber

[Transcript corrections](README.md#5-enable-transcript-corrections-optional) are opt-in. They default to Qwen 3.5 9B on the Mac. Operators can also invite Claude to check text through their subscription. See the [implementation plan and verification results](local-corrections-plan.md). Drafting changes to the [room board](VISION.md) remains a proposal.

A term that sounds ambiguous in one clip can become clear a minute later. If the model can reliably point to that evidence, could the same private review process help keep the board current?

## First experiment — suggest transcript corrections

In our [speech experiments](reports/Local%20speech%20experiments.md), a glossary helped Parakeet recognise project names but added 25 word errors across two ordinary meetings. Can we use the conversation itself to suggest a few useful corrections while leaving correct words alone?

Imagine this fictional exchange. At #19 the model has evidence to revisit the wording in #12.

> **#12 · 00:02:10** — Put the failed requests on the retry cue.
>
> **#19 · 00:03:15** — How long should a request stay on the retry queue?

At a natural pause the operator can open **Corrections** on the laptop. Here’s what a suggestion might look like.

> **#12** — Put the failed requests on the retry ~~cue~~ **queue**.
>
> The same phrase appears as “retry queue” in #19.
>
> **Accept** · **Edit replacement** · **Dismiss**

### What to look for in a trial

- Suggest a specific replacement for a misheard name, acronym or technical term when nearby lines or the dictionary support it. Group repeated occurrences in a line for review and let the operator choose which to change.
- Have a human check uncertain negations, numbers, commitments and sentences split between speakers. Never supply missing speech, reassign a speaker or turn a guess into a decision.
- Leave ordinary disfluencies alone. An empty result is a good outcome when the evidence is weak.

### Comparing local models

The [workshop replay](local-corrections-plan.md#workshop-replay-19-december-2026) compared Qwen 3.5 9B and Claude Haiku 5.5. To compare the two sizes of Qwen, use a fresh discussion.

1. Replay the Mobber transcript locally in chronological order. Every minute of discussion, show the model only the last three minutes of numbered lines and context available at that point. Keep the Teams transcript and comparison out of the prompt. Keep the real transcripts and model output out of Git.
2. Give Qwen 3.5 9B and 4B the same windows and prompt. Ask for [structured suggestions](https://docs.ollama.com/capabilities/structured-outputs) with the target line, exact original words, proposed replacement and supporting line. Let later lines clarify earlier ones.
3. Review the suggestions against the surrounding discussion, then consult Teams as a second opinion. Leave disputed wording unscored. Include fictional controls where a similar word is correct, such as “wait for my cue”.
4. **Prioritise precision.** Count useful corrections, changes proposed to already correct text, missed known errors and unresolved cases separately. Record duplicate suggestions and review time. A few reliable fixes per hour are worth more than a long list the operator has to police.

### During a live session

The operator can run a single check or enable automatic suggestions for the session. Mobber gives the local model numbered excerpts and selected dictionary terms and feedback. Automatic checks run about once a minute and wait for transcription. Recording and manual editing can continue if the model stops.

Mobber rechecks the target and evidence before applying an accepted edit. It preserves the original wording, line numbers, timestamps and speaker assignments. Future checkpoints use the accepted wording. Local review never marks a line as sent, contacts Claude or updates the projector.

## Which model to try

On the **M5 Pro with 48 GB of unified memory**, start with **Qwen 3.5 9B** through a local Ollama instance. Compare the 4B model on the same examples. Try 27B only if the smaller models repeatedly miss important reasoning and the machine has capacity.

| [Ollama model](https://ollama.com/library/qwen3.5) | Approximate download | What we'd learn |
| --- | ---: | --- |
| `qwen3.5:4b` | 4 GB | Can it catch recurring terms and leave correct text alone? |
| `qwen3.5:9b` | 7.6 GB | Does it use later context more reliably and preserve qualifications and dissent? |
| `qwen3.5:27b` | 20 GB | Are any quality gains worth the extra memory and latency? |

Download size is only a starting point for memory planning. Keep the input bounded and measure the loaded model. Cohere's encoder and decoder are configured for CPU and Neural Engine. [Ollama can use Metal](https://docs.ollama.com/gpu) on the GPU. Both workloads share memory and bandwidth. Low CPU utilisation alone can't tell us how well they run together.

## Next experiment — draft changes to the board

The [room board](VISION.md) should help someone who walks in halfway through a discussion understand the design. Keeping it current takes attention away from the engineer operating Mobber. Could a local model prepare a private draft of what changed, ready for the next natural pause?

### A moment in the room

The current proposal says consumers can replay account events for 30 days. Three lines arrive in the transcript.

> **#41 Chris** — We should retain events for 30 days so consumers can recover from outages.
>
> **#42 Sarah** — Actually, compliance only allows us to store those events for seven days.
>
> **#43 Chris** — Ah, in which case we'll need some sort of snapshot mechanism.

When the operator opens the draft, they see four things.

| Suggested change | Evidence to review |
| --- | --- |
| Check the reported seven-day retention limit with compliance. | Sarah raised it in #42. |
| Flag a conflict with the 30-day replay proposal. | Compare the current design and #41 with #42. |
| Add snapshots as a possible recovery mechanism. | Chris suggested this in #43. Nobody agreed to it yet. |
| Ask how a consumer switches from a snapshot to live events. | A question inferred from #43. Label it as the model's question. |

The operator can inspect the original lines, edit a suggestion, apply it or dismiss it. They might bring the conflict to the room immediately and leave the snapshot idea for later. If Sarah clarifies that the limit applies only to personal data, the model should revise the pending suggestion and preserve the qualification.

### Who does what

| Participant | Responsibility |
| --- | --- |
| Local model, enabled explicitly for this session | Follow the current design and recent discussion. Prepare a short private list of changes, contradictions and questions. Stay quiet when nothing changed. |
| Claude, invited by the operator | Challenge the proposal, reason through a failure, draw a sequence diagram, prototype an approach or draft an ADR. Existing checkpoints and questions remain available independently. |
| People in the room | Decide what the team agrees to, what goes into the design and what to share. Applying a design edit never approves a decision. |

Local drafting is a separate choice from recording, projecting and sending text to Claude. No automatic Claude requests, announcements or projector updates. A saved edit follows the existing live board rules. A draft stays private.

### Trial workflow

1. Start with a **Draft locally** action. Give the model a snapshot of the topic, current design, approved decisions and recent numbered transcript lines. Treat speech as quoted evidence. Keep the original wording, speaker assignments and line numbers intact.
2. Request a handful of [structured suggestions](https://docs.ollama.com/capabilities/structured-outputs) with source lines. Allow an empty result. Check each reference and target against the snapshot. Mark suggestions stale if their evidence or target changes. Reuse the design review interaction.
3. Keep local progress separate from Claude's conversation and record of sent lines. A local review must never cause Claude to miss discussion at the next checkpoint.
4. If the drafts are useful, try updating them quietly at pauses while enabled. Combine new material into one pending update, give transcription priority and skip background work when speech falls behind. Turning it off or losing the model should leave recording and manual editing available.

## How to decide

For the live performance check, replay the same fictional engineering discussion with speech alone, then alongside each candidate. Include two active audio sources, an interruption, a retracted proposal, an uncertain constraint, a corrected transcript line and a stretch with nothing worth adding. Use the same prompts and context limits. Separate first load from steady operation.

- **Trust** — Check each correction against the fictional script. For board drafts, check each suggestion against its cited lines. Count unsupported claims, missed changes, duplicate suggestions and proposals presented as agreement. Treat invented agreement as a failure.
- **Operator effort** — Compare time spent editing, dismissing and catching up the room with a manual checkpoint. Can the operator keep contributing? Can a late arrival explain the proposal and the unresolved question?
- **Performance** — Use [Geeks](README.md#check-transcription-performance) to compare the 30-minute P95 real-time factor, queue wait and queue depth. Measure suggestion latency, memory pressure and battery use separately. The speech worker's memory figure excludes Ollama.

Prefer the smallest model that gives trustworthy suggestions, saves the facilitator work and keeps both audio inputs flowing without a growing queue.

## Later possibilities

- **Recall** — Find the lines where the team ruled out polling, even if they called it “checking every few seconds”. Test local embeddings for retrieval.
- **Topic tracking** — Suggest a new *Discussing now* question when the discussion moves on.
- **[Conversation branching](conversation-branching.md)** — Identify when the team starts exploring a second approach and keep each option's assumptions separate until the team compares them.
