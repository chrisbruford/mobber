# From a Claude request to a design revision

[Engineering guide](README.md) · [Audio and speakers](audio.md) · [Transcript corrections](corrections.md) · [Operator walkthrough](../README.md#try-a-checkpoint-and-a-challenge)

Three records answer different questions. A **review** records what Claude returned. A **revision** records what someone changed in the working design. A **decision** records what someone explicitly approved. A single checkpoint can produce one review, several pending edits and zero revisions or decisions.

## Follow a request

**Checkpoint** and **Ask Claude** use [`Desk.vue`](../src/Desk.vue) and the same `POST /checkpoint` route. The action selects the instructions in [`session.ts`](../src/session.ts). A checkpoint asks for a short recap. Challenge, Summarise, Prototype, Draft ADR and free-form questions can all run independently. **Send to Claude** submits the request.

The session remembers `checkpointModel` and `askModel` separately. The shortcuts use `askModel`. Switching models preserves the conversation unless the operator requests a fresh start. The [correction model](corrections.md#choose-where-the-text-goes) is independent. A Claude correction never resumes this conversation. **Preview text** covers only the checkpoint or question. See [Adding a model](README.md#adding-a-model) for how the CLI supplies the model list and how Mobber handles a missing model.

```mermaid
sequenceDiagram
    actor Op as Operator
    participant UI as Desk.vue
    participant State as Session
    participant Node as Node
    participant CLI as Claude Code
    Op->>UI: Send to Claude
    UI->>State: prepare()
    State-->>UI: Request snapshot
    UI->>Node: POST /checkpoint with optional model and resume ID
    opt Explicit model
        Node->>Node: Check ID against Claude list
    end
    Node->>CLI: Check subscription
    Node->>CLI: Use selected model or CLI default, with linked sources only
    opt Leading answer is available
        CLI-->>Node: Partial JSON
        Node-->>UI: Preview text deltas
    end
    alt Complete response
        CLI-->>Node: Result and ID
        Node-->>UI: Final answer and proposals
        UI->>State: finishReview()
        opt Operator accepts selected edits
            Op->>UI: Apply
            UI->>State: Recheck sources
            UI->>State: Commit revision
        end
    else Stopped, interrupted or failed
        UI->>UI: Keep draft for retry
    end
```

### What goes into the prompt

`prepare()` includes the session title, current topic when set, complete working design, approved decisions, selected transcript lines, task and operator focus. Preview shows this outgoing prompt. It cannot show the full prior context that Claude Code may resume. A preview count of zero means **zero transcript lines in this request**. The design still travels.

| Advanced context | Claude Code invocation | Lines included |
| --- | --- | --- |
| Continue this conversation | Resume `session.claude` when available | New or edited lines. A new session starts with all lines unsent. |
| Fresh start with the design | Omit `--resume` | New or edited lines only. Offered once a design version exists. |
| Fresh start with the full transcript | Omit `--resume` | Every line in this session. |

The Mobber session UUID identifies a local meeting. The separate Claude conversation ID identifies the thread the CLI will resume. After a successful fresh start Mobber remembers the new conversation ID. Older answers remain in History. Opening an older answer does not switch threads.

`line()` renders a one-based number, timestamp, resolved speaker name and wording. Comparing that string to `turn.sent` catches a speaker correction as well as a text edit. A fresh start with just the design records skipped line numbers in `omittedLines`. Later responses cannot cite those lines until a correction or full resend includes them again.

### The process and stream boundary

[`server.ts`](../server.ts) validates the request, including the optional conversation UUID and a 200,000-character prompt limit. [`claude.ts`](../claude.ts) removes the API key, auth token and base URL environment overrides from its child environment. It checks `claude auth status --json` for a signed-in, first-party Claude subscription before launching `claude --print`. Unless the session has [linked sources](sources.md), the CLI runs with tools disabled, a restricted configuration and a three-minute timeout. The prompt goes through stdin. Transcript text is quoted as data and the system instructions tell Claude to treat it as untrusted.

The CLI emits streaming JSON. `streamedAnswer()` previews only the leading `answer` string when it can decode it. Mobber’s HTTP response uses newline-delimited JSON. The browser buffers incomplete lines across network chunks. A partial answer is transient.

| Result | What Mobber commits |
| --- | --- |
| Completed answer, usable session ID and valid edits | Stores the review and conversation ID, updates sent markers and makes edits available for review. An empty edit list is valid. |
| Completed answer with invalid design edits | Keeps the answer and advances the snapshot. Marks the proposed edits invalid and drops them as a batch. |
| Malformed structured challenges, failed CLI, lost response or cancellation | No completed review or new sent markers. The operator can retry. A failed resume can be retried with a fresh conversation. |

### Why the snapshot matters

Suppose lines 1–12 are in the snapshot. While Claude responds, audio appends line 13. `finishReview()` records the **original** rendering of lines 1–12. Line 13 is still unsent. Recomputing the sent markers from the live transcript at completion would silently skip it.

After the reply, the operator corrects line 8 from “thirty days” to “seven days”. A pending proposal citing line 8 is now stale. The next continuation sends corrected line 8 and new line 13.

Accepting a [suggested transcript correction](corrections.md#what-a-review-changes) has the same effect as editing the text manually. Running a check, dismissing a suggestion or adding a dictionary rule leaves `turn.sent` untouched. Even when Claude supplied the correction, the checkpoint conversation learns the new wording only on a later submission.

## How a proposal becomes a revision

A structured proposal has a section, a numbered target, plain text and transcript sources. For example, if line 7 discusses duplicate charges, Claude could return this entry in `changes`.

```json
{
  "section": "risks",
  "target": 0,
  "text": "Replaying an event could charge a customer twice.",
  "sources": [7]
}
```

1. **Resolve against the snapshot.** [`parseSuggestions()`](../src/design.ts) interprets target zero as an addition. A positive target refers to the item’s one-based position in the submitted design. Empty text for an existing target requests removal. Mobber retains the original item and its stable ID. A target position is meaningful only within that request.
2. **Check the evidence.** Every proposed edit needs transcript sources. With [linked sources](sources.md#evidence) on, a verified reference also counts. The parser checks section, target, length, repeated targets and line bounds. `finishReview()` rejects citations to omitted lines and saves the cited strings for comparison. The checks establish that a line was available. A person still needs to decide whether it supports the claim.
3. **Review privately.** [`DesignReview.vue`](../src/DesignReview.vue) shows the proposed wording and [source references](../src/Sources.vue). `changedSource()` detects transcript corrections. `stale()` detects changed or removed target items. Conflicting edits cannot be applied. Closing the review preserves pending edits, selections and wording for later.
4. **Commit the selection.** `applySuggestions()` rechecks the evidence. `commitDesign()` validates the whole batch, including duplicate items within a section, before appending one revision. Applying clears the pending batch, including unchecked suggestions. Discarding clears the batch without changing the design. Both preserve the original answer.

[`designItems()`](../src/design.ts) replays each revision’s before and after values by item ID. Version zero is empty. Restoring an earlier version appends the differences as a new revision when needed. The operator can reverse a restore. Correcting a transcript line later leaves existing design text intact.

## Why challenges have separate actions

A risk Claude imagines can be worth exploring without any transcript evidence. For Challenge requests, [`claude.ts`](../claude.ts) asks for a short overview and one to three structured entries. [`parseChallenges()`](../src/challenge.ts) accepts only the risk, detail, question and test text from each entry. The risk is one short sentence, used as the heading. `headline()` splits an older entry, or a long risk, after its first sentence. Any separately proposed design edits still need sources. With linked sources on, an entry can also carry verified references.

[`ChallengeList.vue`](../src/ChallengeList.vue) keeps the operator’s actions in `review.challengeState` keyed by entry index. The original answer stays in `review.challenges` and `review.text`.

- **Add to risks** and **Add to open questions** open an editor. Confirming commits a single revision with no invented citation and records the version on the review.
- **Explore further** fills an editable question about that entry. Sending it creates another review. Closing the draft returns to the challenge.
- **Dismiss** hides the entry from the review and future slides. Undo restores it. Previously saved design items and slides already on screen remain unchanged.
- Older challenges have only Markdown text. They open as one block from which the operator can keep an excerpt.

`approve()` in [`Desk.vue`](../src/Desk.vue) is the distinct action that adds a decision. Generating a draft ADR follows the ordinary review path.

## What leaves the session

| Destination | Contents |
| --- | --- |
| Live projector | [Selected board fields](README.md#how-projection-works) and capture status. Explicit slides can show an answer, a decision or the current design. A design slide names the speaker and time behind each item, but not the words. |
| Design download | [`exportDesign()`](../src/design.ts) writes the title, current working design and approved decisions. Each item names the speaker and time of its transcript lines. |
| Session export | [`exportNotes()`](../src/session.ts) adds original answers including dismissed challenges, focus text and the numbered transcript with its current wording. |

Speaker names come from the current session, so a renamed speaker shows the new name the next time you share or export. Neither Markdown file includes the stored original wording field, correction queue, dictionary, revision log, pending edit list or internal Claude IDs. An old answer can still quote earlier wording. [`Markdown.vue`](../src/Markdown.vue) renders answers with HTML, links, images and automatic links disabled. Design fields use `plainText()` when formatted for Markdown.

A resumed conversation uses the instructions of the current request. Claude Code otherwise repeats the first request's instructions, so `claudeArgs()` passes `--system-prompt-snapshot off`.

[Linked sources](sources.md#evidence) appear in both exports and on projected answers and documents. The live board leaves them out.

## Check a change

[Session tests](../test/session.test.ts) cover request snapshots and corrections. [Design tests](../test/design.test.ts) cover omitted citations, stale items, restoration and exports. [Challenge tests](../test/challenge.test.ts) cover structured responses and the distinction between review, projection and export. The [browser rehearsal](../test/design.check.ts) uses fictional replies, including an interrupted stream. It exercises the client without starting a real Claude conversation.
