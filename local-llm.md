# A local facilitator for Mobber

[Transcript corrections](README.md#5-enable-transcript-corrections-optional) are opt-in. They default to Qwen 3.5 9B on the Mac. Operators can also invite Claude to check text through their subscription. See the [implementation plan and verification results](local-corrections-plan.md). The facilitator below remains a proposal.

The [room board](VISION.md) should help someone who walks in halfway through a discussion understand the design. Keeping it current takes attention away from the engineer operating Mobber. Could a local model prepare a private draft of what changed, ready for the next natural pause?

## A moment in the room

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

## Who does what

| Participant | Responsibility |
| --- | --- |
| Local model, enabled explicitly for this session | Follow the current design and recent discussion. Prepare a short private list of changes, contradictions and questions. Stay quiet when nothing changed. |
| Claude, invited by the operator | Challenge the proposal, reason through a failure, draw a sequence diagram, prototype an approach or draft an ADR. Existing checkpoints and questions remain available independently. |
| People in the room | Decide what the team agrees to, what goes into the design and what to share. Applying a design edit never approves a decision. |

Local drafting is a separate choice from recording, projecting and sending text to Claude. No automatic Claude requests, announcements or projector updates. A saved edit follows the existing live board rules. A draft stays private.

## First experiment

1. Start with a **Draft locally** action. Give the model a snapshot of the topic, current design, approved decisions and recent numbered transcript lines. Treat speech as quoted evidence. Keep the original wording, speaker assignments and line numbers intact.
2. Request a handful of [structured suggestions](https://docs.ollama.com/capabilities/structured-outputs) with source lines. Allow an empty result. Check each reference and target against the snapshot. Mark suggestions stale if their evidence or target changes. Reuse the design review interaction.
3. Keep local progress separate from Claude's conversation and record of sent lines. A local review must never cause Claude to miss discussion at the next checkpoint.
4. If the drafts are useful, try updating them quietly at pauses while enabled. Combine new material into one pending update, give transcription priority and skip background work when speech falls behind. Turning it off or losing the model should leave recording and manual editing available.

## Which model to try

On the **M5 Pro with 48 GB of unified memory**, start with **Qwen 3.5 9B** through a local Ollama instance. Compare the 4B model on the same examples. Try 27B only if the smaller models repeatedly miss important reasoning and the machine has capacity.

| [Ollama model](https://ollama.com/library/qwen3.5) | Approximate download | What we'd learn |
| --- | ---: | --- |
| `qwen3.5:4b` | 4 GB | Can the smaller model handle routine extraction? |
| `qwen3.5:9b` | 7.6 GB | Does it better preserve qualifications, dissent and reversals? |
| `qwen3.5:27b` | 20 GB | Are any quality gains worth the extra memory and latency? |

Download size is only a starting point for memory planning. Keep the input bounded and measure the loaded model. Cohere's encoder and decoder are configured for CPU and Neural Engine. [Ollama can use Metal](https://docs.ollama.com/gpu) on the GPU. Both workloads share memory and bandwidth. Low CPU utilisation alone can't tell us how well they run together.

## How to decide

Replay the same fictional engineering discussion with speech alone, then alongside each candidate. Include two active audio sources, an interruption, a retracted proposal, an uncertain constraint, a corrected transcript line and a stretch with nothing worth adding. Use the same prompts and context limits. Separate first load from steady operation.

- **Trust** — Check each suggestion against its cited lines. Count unsupported claims, missed changes, duplicate suggestions and proposals presented as agreement. Treat invented agreement as a failure.
- **Operator effort** — Compare time spent editing, dismissing and catching up the room with a manual checkpoint. Can the operator keep contributing? Can a late arrival explain the proposal and the unresolved question?
- **Performance** — Use [Geeks](README.md#check-transcription-performance) to compare the 30-minute P95 real-time factor, queue wait and queue depth. Measure draft latency, memory pressure and battery use separately. The speech worker's memory figure excludes Ollama.

Prefer the smallest model that gives trustworthy drafts, saves the facilitator work and keeps both audio inputs flowing without a growing queue.

## Later possibilities

- **Recall** — Find the lines where the team ruled out polling, even if they called it “checking every few seconds”. Test local embeddings for retrieval.
- **Topic tracking** — Suggest a new *Discussing now* question when the discussion moves on.
- **Vocabulary** — Suggest corrections to recurring technical terms for review. Preserve the source transcript.
- **[Conversation branching](conversation-branching.md)** — Identify when the team starts exploring a second approach and keep each option's assumptions separate until the team compares them.
