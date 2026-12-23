# How Mobber works

Mobber runs on one operator’s laptop. **The browser owns the meeting.** Node serves the UI and connects it to native processes. A Swift worker converts audio into attributed text. Corrections can run locally through Ollama. Claude sees selected text when the operator sends a request or enables recurring Claude corrections. The projector shows what the operator chooses to share.

[Setup and operation](../README.md) · [Product vision](../VISION.md) · [Audio and speakers](audio.md) · [Transcript corrections](corrections.md) · [Claude and the design](checkpoints.md) · [Linked sources](sources.md) · [Interactive C4 explorer](mobber-c4.html)

## Follow one idea through the system

Suppose an engineer says “Billing could charge twice if we replay that event.” The transcript reads “building” where the team said “Billing”.

1. [Capture](audio.md) appends a timed `Turn` to the session. Its position gives it a stable transcript line number.
2. A later line names Billing. The operator can edit the clip directly or [check the wording](corrections.md) using a local model or Claude. Accepting “Billing” changes the wording under the same line number.
3. [A checkpoint](checkpoints.md) takes a snapshot. Claude might propose a risk citing that line. The reply goes to **History**. The room still sees the previous design.
4. The operator checks the source, edits the wording and applies it. [`commitDesign`](../src/design.ts) appends a revision. A live board can now show the risk.
5. The team agrees to deduplicate by event ID. Only **Approve decision** adds that agreement to `session.decisions`. Restoring an earlier design leaves the agreement in place.

The operator can also enter a risk manually. Both paths use the same revision and projection code. Recording, sending to Claude and showing the board are independent actions.

## C4 level 1 · System context

```mermaid
flowchart TB
    facilitator["Facilitator<br/>Operates the laptop"]
    team["Engineering team<br/>In the room or on a call"]
    mac["Mac audio<br/>Mic and playback"]
    mobber["Mobber<br/>Shared design and<br/>private transcript"]
    ollama["Ollama<br/>On this Mac"]
    claude["Claude Code<br/>Installed CLI"]
    anthropic["Anthropic<br/>Claude service"]
    facilitator -->|Reviews edits| mobber
    team -->|Reads the board| mobber
    mac -->|Supplies audio| mobber
    mobber -.->|Optional local text checks| ollama
    mobber -.->|Questions, checkpoints or opt-in text checks| claude
    claude -.->|Uses the signed-in account| anthropic
```

The call application has no direct integration with Mobber. System capture hears playback across the Mac. A participant on a call sees the board if someone shares the projector window through the call application.

## C4 level 2 · Containers

Here a container is a running application, process or data store. The two windows use the same bundle. The diagram separates them to show exactly how content reaches the wall.

```mermaid
flowchart TB
    subgraph mb["Mobber on macOS"]
        ui["Operator window<br/>Vue 3 and TypeScript"]
        db[("localStorage<br/>Sessions, dictionaries and room")]
        room["Projector window<br/>Vue at /#room"]
        node["Loopback server<br/>Node.js"]
        speech["MobberSpeech<br/>Swift and Core ML"]
        ollama["Optional local corrections<br/>Ollama"]
        tap["MobberSystemAudio<br/>Swift and Core Audio"]
        ui -->|Writes JSON| db
        db -->|Room updates| room
        ui <-->|HTTP| node
        node <-->|Clips and turns| speech
        node <-->|Text and suggestions| ollama
        tap -->|Playback samples| node
    end
    cli["Claude Code<br/>External CLI on the Mac"]
    anthropic["Anthropic<br/>Remote models"]
    node <-.->|Discovery and model calls| cli
    cli <-.->|Selected text and replies| anthropic
```

### Explore the implementation

Open [`mobber-c4.html`](mobber-c4.html) directly in a browser from a local checkout. The diagrams and explanations work offline. Source links open GitHub. The explorer runs separately from Mobber and uses no meeting data.

- Start with **Audio capture → MobberSpeech** to see how the two inputs become attributed words. Select **Nemotron 3 fast32** to inspect speaker matching.
- Open **Containers** to follow the operator app, local server, speech worker or room display. Arrows on cards open another diagram. An information icon opens the implementation details.
- Follow [**Model choices**](mobber-c4.html#models) from the installed models and signed-in account to the three menus. [**Corrections**](mobber-c4.html#corrections) traces an excerpt through either provider to [private review](corrections.md#follow-a-check).
- Follow **Claude checkpoint → Operator review** to see how a suggestion reaches the working design. **Deployment** shows which processes run on the Mac.

Choose **Details** to read every step and its source links in order. This is the default on narrow screens. In a diagram, drag to pan, use **+** and **−** to zoom, and **Fit** to reset. **Esc** closes a detail panel or steps up the C4 hierarchy.

## C4 level 3 · Operator app

[`pnpm start`](../package.json) type-checks and builds with Vite, then runs [`server.ts`](../server.ts). The server reads files from `dist/` on each request, so pressing **r** in its terminal runs `pnpm build` and the next page load gets the new UI. [CLI packaging](../package-cli.ts) bundles the same server, UI and compiled Mac helpers. [Setup](../setup.ts) resolves the helper paths and persistent model cache independently of the operator's working directory. It binds to `127.0.0.1` on `PORT`, default `4317`. [`main.ts`](../src/main.ts) selects the root Vue component once, based on the URL fragment.

The operator components share one reactive `Session`. The arrows below trace changes to that state. Only committed revisions and approved decisions feed the corresponding sections of the board.

```mermaid
flowchart TB
    subgraph operator["Operator window"]
        direction TB
        capture["Transcript.vue + audio.ts<br/>Capture and manual edits"]
        models["useModels.ts<br/>Ollama and Claude lists"]
        checks["LocalCorrections.vue + useCorrections.ts<br/>Check and review wording"]
        desk["Desk.vue<br/>Claude requests and review"]
        session["session.ts<br/>Turns and reviews"]
        editor["Design.vue<br/>Manual editing"]
        design["design.ts<br/>Revision log"]
        app["App.vue<br/>Session and projection"]
        board["board.ts + Board.vue<br/>Select and render content"]
        models -->|Local or remote| checks
        models -->|Claude only| desk
        capture -->|Turns| session
        checks -->|Accepted wording and rules| session
        desk -->|Replies| session
        session -->|Applied design edits| design
        editor -->|Manual edits| design
        session -->|Session state| app
        app -->|Selects content| board
        design -->|Current items| board
    end
```

### Source map

| Responsibility | Entry points | What to look for |
| --- | --- | --- |
| Session lifetime | [App.vue](../src/App.vue), [session.ts](../src/session.ts) | The first session is active. Switching remounts the desk with a new session ID. |
| Transcript | [Transcript.vue](../src/Transcript.vue), [audio.ts](../src/audio.ts), [streams.ts](../src/streams.ts) | Capture continues while the operator changes tabs within the desk. Display paragraphs retain the original turns. |
| Speech inference | [speech.ts](../speech.ts), [Swift worker](../speech/Sources/MobberSpeech/main.swift) | A long-lived worker keeps model weights and voice state between clips. |
| Model discovery | [useModels.ts](../src/useModels.ts), [models.ts](../src/models.ts), [discovery.ts](../discovery.ts) | Load each provider independently, display short labels and check explicit IDs against the provider list. |
| Transcript corrections | [LocalCorrections.vue](../src/LocalCorrections.vue), [useCorrections.ts](../src/useCorrections.ts), [inference.ts](../inference.ts), [corrections.ts](../src/corrections.ts) | The operator picks a model and reviews verified suggestions. Correction requests leave the checkpoint conversation and sent markers alone. |
| Requests and reviews | [Desk.vue](../src/Desk.vue), [claude.ts](../claude.ts), [DesignReview.vue](../src/DesignReview.vue), [ChallengeList.vue](../src/ChallengeList.vue) | The desk owns request state. The session stores completed answers, pending proposals and review outcomes. |
| Linked sources | [LinkedSources.vue](../src/LinkedSources.vue), [useLinked.ts](../src/useLinked.ts), [sources.ts](../sources.ts), [evidence.ts](../evidence.ts) | The server keeps the list and tokens. A session keeps IDs. See [Linked sources](sources.md). |
| Working design | [Design.vue](../src/Design.vue), [design.ts](../src/design.ts) | Replay revisions by item ID. Save a manual edit, apply a batch or restore an earlier version. |
| Room display | [board.ts](../src/board.ts), [Board.vue](../src/Board.vue), [Projector.vue](../src/Projector.vue) | Both views render the same selected board. Only the operator gets editing controls. |

## State and lifetime

| Where | Contents | Lifetime |
| --- | --- | --- |
| `localStorage["mobber.sessions.v1"]` | JSON array of sessions, including turns and original wording, names, correction queues and session rules, local scheduling, model choices, design revisions, reviews, decisions and Claude conversation IDs | Survives a reload and a server restart in the same browser profile and origin. A different port has separate storage. |
| `localStorage["mobber.dictionaries.v1"]` | Personal and project dictionaries with short terms, rules and counts | Other sessions on this origin can opt in to the same dictionary. Session rules still apply. |
| `localStorage["mobber.room"]` | Capture status and elapsed time plus either a board or a slide | Written during sharing. Cleared on session switch, clear screen, operator startup and page hide. |
| Operator components | Raw sample buffers, in-flight work, drafts, previews, diagnostics, correction undo and permission for recurring Claude checks | In memory. Reloading or switching sessions ends recurring Claude checks. |
| `~/.mobber/sources.json` and the Keychain | [Linked sources](sources.md#what-is-saved-and-where) and their tokens | Survive a restart. Removed with the source. |
| Swift worker | Voice references, anonymous tracks and model state | Pause preserves them. Audio for a different session resets the voice state. Worker exit drops it. |
| Node and Ollama | Model lists and a private local runner | Node caches each list independently. Disabling checks, leaving the session or reaching the idle timeout releases the runner. |
| Claude Code | Checkpoint and question history | Mobber keeps a conversation ID for resuming. Correction calls run with session persistence disabled and never resume that thread. |

[`App.vue`](../src/App.vue) deep-watches the sessions array and writes the full JSON value. Use **one operator tab per origin**. Two operators can overwrite each other’s state and a new operator window clears the shared view. There is no server-side session database or merge protocol. If a write fails, the operator sees a save warning. Export before leaving. The [Markdown exports](checkpoints.md#what-leaves-the-session) omit some internal state and cannot restore a running session.

### How projection works

`show()` opens a named `/#room` window. While sharing, a Vue effect writes the `Room` value. The projector reads it on load and again on each relevant `storage` event. It needs the same origin and browser profile. The room key limits what the UI renders. Both windows have access to the same origin’s storage, so share only the projector window with other people.

- **Live board.** [`boardFor()`](../src/board.ts) reads saved design items. Architecture takes priority, then problem, requirements, constraints and assumptions. A recognised arrow flow takes the proposal area, otherwise the board uses up to three points from the chosen section. The topic, questions, risks, decisions and latest checkpoint time are selected separately.
- **Slide.** The operator explicitly sends a snapshot of an answer, document or decision. Its content stays fixed while the capture indicator and clock update. **Show board** returns to the latest saved state.
- **Private work.** Transcript drafts, correction suggestions, dictionaries, model choices, pending design edits and diagnostics stay outside `Room`. Projecting a Claude reply is an explicit disclosure of that reply. Keep new private fields off the object written to the room key.

## Local HTTP contract

[`server.ts`](../server.ts) checks the exact loopback `Host`. POST requests also require the matching `Origin` and `X-Mobber: 1`. The request body limit is 1,600,000 bytes. Audio methods require a Mobber session UUID in `X-Session`. Correction routes use a separate owner UUID generated by [useCorrections.ts](../src/useCorrections.ts) for the mounted view. This lets a late stop cancel only its own work. The Claude conversation ID travels separately in checkpoint JSON.

| Route | Input | Response |
| --- | --- | --- |
| `POST /setup` | Empty body | Speech compatibility, installation, readiness and current progress. |
| `POST /setup/speech` | Empty body, explicit operator request | Start or rejoin local speech setup. Poll `/setup` while it runs. |
| `GET /speakers` | `X-Session` | Active introduction IDs for that session, or an empty array. |
| `POST /speakers` | Mono Float32 samples, `X-Speaker` UUID and `X-Source` of `mic` or `call` | Introduction result and active IDs. |
| `POST /speech` | Mono Float32 samples, `X-Source` of `mic` or `call` | Clip-relative turns, optional warning, engine and worker memory. |
| `POST /system-audio` | Empty body | Continuous binary stream of mono Float32 playback samples at 16 kHz. Closing the request releases the tap. |
| `POST /models/local` and `POST /models/claude` | Empty body, optional `X-Refresh: 1` to bypass cached discovery | JSON array of model IDs. Claude includes the resolved default ID in the `X-Default-Model` response header when available. |
| `POST /checkpoint` | JSON with `prompt` and optional `session`, `challenge`, Claude `model`, `sources` IDs and `investigate` text | Newline-delimited JSON with optional deltas, opened sources and notices, then a completed answer or error. |
| `POST /sources`, `/sources/pick`, `/sources/remove` | Empty body, or `id` to remove | Saved sources without tokens, and the IDs just added. `pick` opens the macOS file window. |
| `POST /sources/servers` | Empty body | Names and addresses of the MCP servers in the operator's Claude setup. |
| `POST /sources/check` | `name`, `url`, `auth` and optional `token` | Tools with their labels, and a check ID. |
| `POST /sources/add` | The check ID and chosen `tools` | Same as `/sources`. Refuses tools that make changes. |
| `POST /corrections` | [Numbered text, progress, selected rules and optional focus](corrections.md#follow-a-check), `X-Session` owner UUID and optional local `X-Model` | Check state and verified proposals when complete. Omitting the header selects Qwen 3.5 9B if installed. |
| `POST /corrections/claude` | Same payload and owner, with a required Claude `X-Model` | Same response. Each call starts a fresh CLI request with session persistence disabled. |
| `POST /corrections/stop` | `X-Session` owner UUID | Cancels that owner’s check and releases its local runner. |

Node allows one active system capture and one checkpoint or question at a time. A second request of the same kind gets HTTP 409. Corrections run independently and report `busy` during another correction call. The [speech bridge](../speech.ts) serialises access by rejecting a simultaneous clip. Capture and a Claude request can run together. Keep the server on loopback. These checks assume a local operator.

## Adding a model

The operator window [loads both lists independently](../src/useModels.ts) on startup and when it regains focus. No code changes are needed to add a model reported by either provider.

- **Ollama.** Run `ollama pull <tag>` and confirm the tag appears in `ollama list`. [Local discovery](../inference.ts) reads `/api/tags` from a temporary private Ollama process with cloud disabled. It skips cloud tags and remote manifests, then stops the process. Qwen 3.5 9B stays the preferred model. If absent, the operator chooses a model explicitly.
- **Claude.** Sign in with `claude auth login`. [Claude discovery](../claude.ts) checks the subscription and sends a stream-JSON `initialize` control request with no user prompt. It keeps unique full model IDs from `resolvedModel` or a full `value`. Account details stay out of HTTP responses. Ask Claude and Checkpoint show the family of the CLI’s `default` entry, for example **Default (Opus)**. When the CLI omits the resolved ID, the label stays **Default**. Either way, the default selection omits `--model` so Claude Code can follow account changes.

The [server cache](../discovery.ts) shares concurrent requests and refreshes each list on the first lookup after five minutes. A failed lookup retains the last successful list, or an empty list on first use, and allows another attempt after 30 seconds. A successful empty list clears old entries. The server checks explicit selections against the appropriate provider before inference. Saved preferences survive an unavailable model. Restarting the server clears both caches.

Discovery checks availability only. Try [fictional notes](../README.md#5-enable-transcript-corrections-optional) before relying on a new model. Local corrections need structured output with thinking off and at least 8,192 tokens of loaded context. Claude corrections need structured output and the selected ID in `modelUsage`. If a CLI update changes the initialization response, check the [adapter tests](../test/models.test.ts) and the [browser rehearsal](../test/design.check.ts).

See [what each action sends](corrections.md#choose-where-the-text-goes) for the differences between Corrections, Checkpoint and Ask Claude.

## Make a change safely

| Changing | Start with | Rehearse |
| --- | --- | --- |
| Corrections or model discovery | `pnpm test` | [Correction](../test/corrections.test.ts) and [model](../test/models.test.ts) tests cover evidence, retries and provider selection. `pnpm test:design` exercises all three menus and remote opt-in with scripted replies. |
| Session, board, prompt or revision rules | `pnpm test` | [Session](../test/session.test.ts), [board](../test/board.test.ts), [challenge](../test/challenge.test.ts) and [design](../test/design.test.ts) tests exercise the rules without Vue. |
| Linked sources or Claude launch settings | `pnpm test` | [Source tests](../test/sources.test.ts) use fake commands. [`pnpm test:sources`](../test/sources.check.ts) uses the real CLI and Keychain with fictional files. |
| Vue interactions or projection | `pnpm build` | [`pnpm test:design`](../test/design.check.ts) runs a separate preview with scripted Claude replies, a synthetic audio stream and a second window. |
| Capture or speaker attribution | [Speech setup](../README.md#quick-start) and `pnpm test` | [`pnpm test:speech`](../test/speech.check.ts) uses synthetic voices. [`pnpm test:call`](../test/call.check.ts) exercises a test tap after `pnpm call`. |

**During a live session**, a different port alone still leaves two processes reading the same `dist/` if they share a working directory. Use `pnpm test:design` for the isolated browser check. For a type-checked build use `pnpm build --outDir .mobber/check-build`. Keep real sessions, voice data and Claude IDs out of fixtures.

[Conversation branching](../conversation-branching.md) and [local design drafting](../local-llm.md) are proposals. The current implementation keeps one active Claude conversation per session for questions and checkpoints and runs speech inference locally.
