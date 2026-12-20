# Benchmark transcript corrections

Use this when a person has checked what was said in a meeting. One case pairs the **original wording** with a separate list of reviewed edits. You can add meetings, compare models and rescore saved runs as more edits are reviewed. For speech recognition and word error rate, see the [audio replay guide](../test/LocalSpeech/README.md).

Run these commands from the repository root after [setup](../README.md). Import, validation and scoring work offline. Only `run` calls a model. The suite lives in `~/.mobber/benchmarks/corrections/` on this Mac, shared by all worktrees. Back it up privately with the original exports. A Git clone contains only the runner and fictional tests.

## 1. Add the original transcript

Use **Export** in the top bar **before** accepting corrections or editing clips. Mobber exports the current wording. If edits have already been made, find the original export. The design download has no transcript.

Choose an anonymous ID such as `meeting-01` and keep the source file outside the repository. Case IDs and run names start with a lowercase letter or digit and can include lowercase letters, digits, hyphens and underscores up to 64 characters.

```sh
pnpm benchmark:corrections add meeting-01 "$HOME/Private/meeting-01.md"
```

The importer keeps only the `## Transcript` section. It expects one physical line per turn, consecutive numbers starting at 1 and timestamps in order. A fictional example follows.

```markdown
## Transcript

#1 [00:00:04] Avery: Check the cue, then the cue.

#2 [00:00:12] Sam: The queue is empty.

#3 [00:00:20] Avery: Wait for my cue.
```

Look in `~/.mobber/benchmarks/corrections/cases/meeting-01/`. Keep `transcript.md` unchanged. Store any independent reference, such as a second transcription, separately for human review. For each additional meeting, repeat the import with a fresh ID. An existing case is never overwritten.

## 2. Record what the reviewer confirmed

Open the case's `labels.json`. Keep the generated `transcript` fingerprint and edit the `labels` array. For the example above, suppose the reviewer confirmed the first edit, was unsure about the second and rejected changing “my cue”. The array would be

```json
[
  {"line":1, "from":"cue", "to":"queue", "occurrence":1, "status":"confirmed"},
  {"line":1, "from":"cue", "to":"queue", "occurrence":2, "status":"uncertain"},
  {"line":3, "from":"cue", "to":"queue", "status":"rejected"}
]
```

Use the Mobber line number and exact, case-sensitive wording. Each term must be 1–50 characters. For repeated whole terms, count from 1 left to right and add a separate entry for each reviewed occurrence. You can add a private `note` recording the evidence.

| Status | Use when | Scoring |
| --- | --- | --- |
| `confirmed` | A person explicitly validated this edit here | Expected correction |
| `rejected` | A person explicitly ruled out this edit here | False positive if offered |
| `inferred` | A second transcript or model supports the edit without human confirmation | Awaiting review |
| `uncertain` | The evidence is ambiguous | Awaiting review |

Agents should preserve the reviewer's exact decisions. Never promote a model prediction, a matching reference or silence to human validation. Update an existing entry when the reviewer decides. Keep real text, labels and predictions out of Git, PRs, screenshots and shared logs.

```sh
pnpm benchmark:corrections check meeting-01
pnpm benchmark:corrections check
```

The first checks one case. The second checks all cases. Fix missing terms, ambiguous occurrences, duplicate labels or overlapping confirmations before running. A changed transcript requires restoring the original or importing a new case. Keep the fingerprint intact.

## 3. Run and compare models

Use an [installed model](../README.md#5-enable-transcript-corrections-optional). The arguments after `run` are case ID, run name and exact model ID.

```sh
pnpm benchmark:corrections run meeting-01 baseline-4b qwen3.5:4b
pnpm benchmark:corrections run meeting-01 baseline-9b qwen3.5:9b
pnpm benchmark:corrections score meeting-01
pnpm benchmark:corrections score
```

Each run starts with an empty dictionary and checks once per minute containing speech, including the last partial minute. Mobber builds its usual recent windows and verifies proposals. Only numbered text enters the replay. It gets no speaker fields, labels, reference transcript, accepted edits or simulated feedback. The [historical workshop replay](../local-corrections-plan.md#workshop-replay-19-december-2026) included feedback, so its results are a separate experiment.

**Remote runs send meeting excerpts to Anthropic and consume subscription usage.** Agents need explicit permission for that case and model. With permission, use `pnpm benchmark:corrections run meeting-01 remote-v1 "$CLAUDE_MODEL" --allow-claude` with the exact discovered Claude ID in `CLAUDE_MODEL`. The flag applies to that run alone. There is no provider fallback.

A completed run saves suggestions, model ID, date and per-check timings to `runs/<run-name>.json` in the case folder. Choose a fresh name for a repeat. If Ollama becomes unavailable or reports memory pressure, the runner waits five seconds and retries that window once. Its timing includes the wait. Remote calls never retry automatically. If a check still fails, the runner stops without saving a partial score.

## 4. Read the results

`score` groups saved runs by run name and model and lists the cases included. Reuse each model's run name across meetings. Compare matching case lists and keep some meetings separate from prompt tuning. Each suggested occurrence counts once. Different quoted spans match if the edit produces exactly the same line.

- **Judged precision** is confirmed hits (`tp`) divided by hits plus explicit false positives (`fp`).
- **Recall** is hits divided by all confirmed occurrences, including misses (`fn`).
- **Unjudged** counts suggestions with no human verdict, including alternative spellings. Review them in the private run file, update `labels.json`, then rerun `check` and `score` without calling a model.
- **Mean milliseconds** covers a full check including verification. `checks` counts windows. Ratios with no denominator show `n/a`.

In the example, offering “cue → queue” on lines 1 and 3 yields one hit, one unjudged occurrence and one false positive. Judged precision is 50% and recall is 100%. Always report the unjudged count and number of confirmed occurrences alongside rates. A small or selectively reviewed set tells you little about accuracy on a new meeting.
