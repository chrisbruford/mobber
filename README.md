# Mobber

[Product vision](VISION.md) · [Interactive C4 explorer](docs/mobber-c4.html)

## Quickstart

The minimum steps to get local transcription, Claude checkpoints and local transcript corrections. You need an Apple silicon Mac with macOS 14 or later, about 8 GB free for speech plus room for the Ollama model, and a Claude subscription that includes Claude Code.

1. Install the [Command Line Tools](https://developer.apple.com/documentation/xcode/installing-the-command-line-tools) (`xcode-select --install`), [Node.js 24+](https://nodejs.org/en/download), the [Claude Code CLI](https://code.claude.com/docs/en/quickstart) and [Ollama](https://ollama.com/download). Open Ollama once so its server runs.
2. Run these commands in Terminal:

   ```sh
   npm install --global pnpm@10.34.9
   git clone https://github.com/chrisbruford/mobber.git
   cd mobber
   pnpm install --frozen-lockfile
   pnpm speech                # builds the speech worker and downloads the models
   claude auth login          # skip if already signed in
   ollama pull qwen3.5:9b     # default local correction model
   pnpm start
   ```

3. When Terminal shows `Mobber ready at http://127.0.0.1:4317`, open [http://127.0.0.1:4317/](http://127.0.0.1:4317/) in Chrome. Skip the tour.
4. **Transcribe:** choose **Sessions → New session**, then **Start recording → Start microphone**. Allow microphone access. Get consent from the room first.
5. **Claude summary:** choose **Checkpoint → Send to Claude**. The reply appears in the operator window only.
6. **Local corrections:** in the **Corrections** bar under the recording controls, check that the model menu shows **Qwen 3.5 9B** with a shield. Turn on the switch for checks about once a minute, or select refresh for one check now. Select **Corrections** to review suggestions.

If **Setup** reports a problem, see [Troubleshooting](#troubleshooting). Each step is explained in full under [Run from source](#run-from-source).

Mobber gives engineers a [shared design board](#the-room-board) on the projector and a private operator view on one laptop. It transcribes locally, tracks speakers and keeps a [living design document](#living-design-document). The team decides when to invite Claude into the discussion.

If a technical term sounds wrong, edit the clip yourself or [ask for spelling suggestions](#5-enable-transcript-corrections-optional). Checks are off by default. Use an installed Ollama model for a local check, or ask Claude to check text through your subscription.

The [engineering guide](docs/README.md) traces [audio into the transcript](docs/audio.md), [corrections and model choices](docs/corrections.md) and [Claude reviews into design revisions](docs/checkpoints.md).

[Local board drafts](local-llm.md#next-experiment--draft-changes-to-the-board) and [conversation branching](conversation-branching.md) are proposals.

## Quick start

Only the operator needs Mobber. The board, tour and typed notes work without a microphone or AI account. Live transcription requires **Apple silicon, macOS 14 or later and arm64 Node.js**. Neither Claude nor Ollama is required for recording.

### Start from the CLI archive

With [Node.js 24+](https://nodejs.org/en/download) and npm installed, open Terminal in the folder containing the Mobber archive and run the following command.

```sh
npx ./chrisbruford-mobber-0.1.0.tgz
```

Mobber opens [the board](http://127.0.0.1:4317/) in your default browser. Use Chrome for recording. Add `--no-open` to choose the browser yourself. Leave Terminal running and press **Control+C** when finished. Use the same browser profile and port each time to see your saved sessions.

1. Choose **Take the tour** or skip straight to a session. The tour uses a temporary example with a scripted checkpoint and fictional sources. It never records, downloads models or calls an AI provider. **Share live board** opens a separate projector only when you click it. **Play discussion** shows Tom and Asha’s words at speaking pace on the laptop. Choose **Show full transcript** to skip ahead. Exit to clear the projector and return to your session. Replay from **Sessions → Replay the tour**.
2. For recording, choose **Setup → Download speech models**. A dashed circle marks a pending step, a spinner shows work in progress and a checkmark means the step is complete. A warning triangle marks a problem. Leave Mobber running while you use the board. The CLI includes the compiled Mac helpers. It keeps Cohere and Nemotron in `~/.mobber/models/` across upgrades and uses the Hugging Face cache under Documents for Whisper and SpeakerKit. Allow about 8 GB free and grant access to Documents if requested. Close and reopen Setup to check progress. Retry reuses verified files.
3. Choose **Test microphone access** to check permission. It immediately releases the microphone. Once transcription is ready, get consent and choose **Start recording → Start microphone**. Audio stays on your Mac.
4. Optionally connect [Claude Code](#4-enable-claude-checkpoints-optional) or [local text corrections](#5-enable-transcript-corrections-optional). Use **Setup → Check again** after installation.

If you don't have the archive, [build one on a Mac](#build-a-cli-archive-or-static-demo) or run from source below.

## Run from source

### 1. Install the tools

Open Terminal. If you already have Git, Node.js 24+ and pnpm 10, skip to [Start Mobber](#2-start-mobber).

1. On macOS, run `xcode-select --install` to get Apple's [Command Line Tools](https://developer.apple.com/documentation/xcode/installing-the-command-line-tools), including Git and Swift. Finish the installer before continuing. On other systems, install [Git](https://git-scm.com/downloads) for the sample and manual notes.
2. Install [Node.js](https://nodejs.org/en/download) 24 or newer with npm. Open a new Terminal window and check `node --version`.
3. Install the [pnpm](https://pnpm.io/installation) version pinned in this repository with `npm install --global pnpm@10.34.9`. Check `pnpm --version`.

### 2. Start Mobber

Run these commands from the folder where you want to keep the project.

```sh
git clone https://github.com/chrisbruford/mobber.git
cd mobber
pnpm install --frozen-lockfile
pnpm start
```

Wait for `Mobber ready at http://127.0.0.1:4317`. Leave Terminal running and open [http://127.0.0.1:4317/](http://127.0.0.1:4317/) in Chrome on the same laptop. Use one operator tab.

On first launch, take or skip the tour. Choose **Open example board → Share live board**. A second window shows an account service, an event bus and two consumers. Try **Edit flow** on the laptop. Add a third consumer and watch the preview, then save. The diagram on the projector should change. Choose **Clear screen** when you're finished. This rehearsal needs no Claude account or microphone.

Press **Control+C** in Terminal to stop the server. To start it again, run `pnpm start` from the `mobber` folder. Run all remaining commands from that folder too.

After a UI change, press **r** in that Terminal to rebuild. The open page doesn't change, so a recording continues. Refresh the browser when you're ready. Changes to the server need a restart.

### 3. Enable live transcription

Check for Apple silicon (`arm64`) and Swift 6 or newer. Update the Command Line Tools if needed. Run `pnpm build:speech` to compile just the worker, then use **Setup → Check again → Download speech models** while the server runs. For full setup from Terminal, stop the server first.

```sh
uname -m
swift --version
```

Allow about **8 GB of free space** for dependencies, the build and speech models. The first setup needs internet access to GitHub and Hugging Face. It can take several minutes.

```sh
pnpm speech && pnpm start
```

Setup builds the Swift worker, then downloads and verifies Cohere Transcribe 2 2B and Nemotron 3 fast32 in `.mobber/models/` (about 4.3 GB). Whisper small.en and SpeakerKit use the Hugging Face cache under Documents. Allow Terminal access to Documents if macOS asks. Both model pairs should report that they are ready before the server starts. Repeat `pnpm speech` after changes to the speech worker.

**Check the microphone.** Open Mobber, choose **Sessions → New session**, then **Start recording → Start microphone**. Allow Chrome to use the microphone. Speak a sentence and select **Pause**. The level meter should move while you speak. Once the clip finishes processing, you should see your words. Hover over **Local transcription** to see the model names. The first clip can take longer while the models load.

#### System audio on macOS (experimental)

On macOS 14.2 or newer the CLI includes this helper. When running from source, run `pnpm call` after speech setup and after updating `speech/CallAudio/`. Microphone-only recording works without the helper.

Mobber uses a [private Core Audio tap](https://developer.apple.com/documentation/coreaudio/catapdescription) to hear playback from **all apps on the Mac**, including notifications, other tabs and unrelated calls. No app selection is needed. Mobber cannot tell when a call ends and does not notify participants. Get everyone’s agreement, silence notifications and pause other media before you begin.

| Recording source | What it captures |
| --- | --- |
| **Microphone** (default) | You and the room, including any sounds reaching the microphone. |
| **Mic + system audio** | The microphone and Mac playback on separate tracks. Use this for both sides of a Slack Huddle, Teams meeting or browser call. Muting yourself in the meeting leaves Mobber’s microphone on. |
| **System audio** | Mac playback only. Use when your voice is already coming through a separate meeting-room device, or when only listening. |

1. Put on headphones for the first test. Choose the recording source beside **Start recording**. If you use **Introduce speakers**, choose **Microphone** for yourself and **System audio** for someone on the call. Mobber infers speakers from their voices without accessing a meeting roster.
2. Select **Start recording** and confirm the sources. Allow system audio recording for the app running Mobber if macOS asks. If playback is audible but the System meter stays flat, check **System Settings → Privacy & Security → Screen & System Audio Recording** for that app. Restart it if prompted.
3. In combined mode, speak in turn and then briefly interrupt each other. Look for two meters, a single session clock and a **System audio** label beside the other person’s words. Playback from all apps shares one track, so simultaneous remote voices can still overlap.
4. Choose **Pause** in Mobber when finished, even after leaving the call. Wait for the last transcript batch. To check speakerphone echo, repeat without headphones and look for a repeated sentence when only the remote person speaks.

See [the capture test results](reports/Call%20audio.md) for what has been verified with synthetic audio.

### 4. Enable Claude checkpoints (optional)

Install the [Claude Code CLI](https://code.claude.com/docs/en/quickstart) on the operator's laptop. Sign in with a Claude subscription that includes Claude Code. Skip the login command if you're already signed in.

```sh
claude --version
claude auth login
claude auth status --text
```

Choose **Setup → Check again**. If installation changed your shell path, restart Mobber from a new terminal.

In a new session, select **Try a sample discussion → Checkpoint → Preview text**. Check the text, close the preview and select **Send to Claude**. The reply and any proposed design changes appear in the operator window. Mobber uses the signed-in subscription and requires no API key. Use a recent Claude Code release with structured output support. We tested with 2.1.350.

**Checkpoint** and **Ask Claude** each have a **Claude model** menu. Both start on **Default**. When Claude Code reports the default model, its family appears in brackets, for example **Default (Sonnet)**. Leave this selected to follow changes to your account default. Choose a model reported by your signed-in Claude Code CLI to override either one for this session. The Ask setting also covers the shortcuts and follow-up questions. Changing models keeps the current conversation. Use **Advanced context** for a fresh start.

Mobber checks Claude Code and Ollama in the background when you open or return to the operator window. Discovery sends no meeting text and runs no inference. The server caches each list for five minutes. If a saved model disappears, Mobber keeps your choice and marks it unavailable. Pick another model or return to Mobber after restoring it. See [Adding a model](docs/README.md#adding-a-model) for setup and compatibility checks.

### 5. Enable transcript corrections (optional)

The **Corrections** bar sits beneath the recording controls. Use the model menu on the right. A shield with a tick beside the model means this check runs on your Mac. The separate **Local transcription** label refers to audio only. The browser remembers your selection for this session. Switching models stops current work and turns off scheduled checks. There is no automatic switch between local and remote.

- The switch on the left enables automatic checks about once a minute. It is off in a new session.
- The refresh icon runs a check now, even with automatic checks off. Click the spinner to cancel the current check.
- Select **Corrections** or its count to review suggestions and edit the dictionary.

**On this Mac.** The default is Qwen 3.5 9B. Install [Ollama](https://ollama.com/download) and make sure the `ollama` command is on the path in the terminal running Mobber. With Ollama running, download the model once.

```sh
ollama pull qwen3.5:9b
```

The picker lists local Ollama tags installed on this Mac, including alternatives such as `qwen3.5:4b`. If the default is missing, choose an installed model or pull it first. Mobber starts a private loopback Ollama process with cloud disabled and never downloads Ollama models. Speech and local corrections share memory. Local checks wait for transcription and pause under macOS memory pressure.

The switch setting persists for local models in this session. To rehearse, add “Use the retry cue.” and “The retry queue is busy.” as separate notes, then select refresh. The model may suggest **cue → queue** or return no suggestions. If the model is unavailable, fix the setup and select refresh again.

**Remote through Claude.** Use the subscription login from step 4. Choose a model under **Remote · Anthropic** and check the notice below the controls. Selecting it sends no meeting text. The choice is independent of Checkpoint and Ask Claude.

- **Ask Claude now** (refresh) checks recent transcript lines once, including typed notes. It leaves the switch as it was.
- **Ask Claude every minute** (switch) also allows checks of earlier lines. **Pausing recording does not stop these checks.** Turn off the switch to stop them. Switching model, dictionary or session, or reloading the page, also ends this permission. The saved model choice survives a reload. Text already sent cannot be recalled.

Claude checks send numbered transcript excerpts, selected dictionary terms and feedback rules to Anthropic. Verification may send shorter excerpts and a proposed edit in further requests. Each call counts towards subscription usage. Audio stays on the Mac. These checks use a fresh conversation each time and leave checkpoint history and line tracking alone.

**Reviewing suggestions**

1. A recent check reads up to three minutes of numbered text. Each check includes up to 48 lines and 16 rules within a byte budget. Lines over 1,200 characters are skipped.
2. Mobber checks the quoted words and your rules. The private review shows where the replacement appeared, whether it came from your dictionary or whether the model inferred it from context.
3. Review each proposed edit against the cited wording. If the same words appear several times in a clip, tick each occurrence you want to change. None are preselected. Use the pencil to adjust the replacement first. **Accept** saves the edit. **Dismiss** skips that change on this line. **Never suggest this pair** blocks the substitution. **Protect** preserves a term. **Undo** reverses the last review while it is still available. The regular transcript editor shows the original wording.
4. Expand **Dictionary** to add, edit or remove rules. Accepting a suggestion records a preference. Editing text in the transcript leaves the dictionary unchanged. Rules stay in this session by default. To reuse them, explicitly choose **Personal** or **New project** and select the same dictionary in another session on this browser. New rules then go into that dictionary. Session rules continue to apply. Switching dictionaries clears pending suggestions and earlier-line checks. Only short terms and counts are shared.
5. While enabled, a newly accepted spelling or protected term can trigger a review of earlier lines. For a name the dictionary already knows, a newly accepted correction triggers a search for that specific substitution. Mobber works backwards through one small batch per check, giving recent speech priority. It can continue while recording is paused. Every proposed change still needs your approval.
6. Switching off cancels work and releases the local model if running. You can still review queued suggestions and edit the transcript. The session export and the next checkpoint or question use the corrected text. The design download names the speaker and time behind each item, but omits the transcript. Neither file nor the projector includes the review queue or dictionary.

This is an experiment in English technical vocabulary. Models can miss mistakes or confuse distinct products. Check the wording before accepting, especially names, quantities and commitments. See [how Mobber verifies a correction](docs/corrections.md) and the [workshop replay](local-corrections-plan.md#workshop-replay-19-december-2026).

To compare models on your own meetings, [add an original transcript and validated corrections to the private benchmark](docs/correction-benchmark.md). You can rescore saved suggestions offline as you review more edits.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| `pnpm` is missing or npm denies a global install | Replace `pnpm` in each command with `npx pnpm@10.34.9`, for example `npx pnpm@10.34.9 start`. |
| Port 4317 is in use | Stop the other server or run `PORT=4320 pnpm start` on macOS and open [http://127.0.0.1:4320/](http://127.0.0.1:4320/). Sessions are specific to the browser profile and port. Return to the original address to see previous sessions. |
| The level meter stays flat | Check Chrome's microphone permission for the local site, [macOS microphone access](https://support.apple.com/guide/mac-help/control-access-to-the-microphone-on-mac-mchla1b1e1fe/mac) for Chrome and the selected input device. |
| Speech is unavailable | Open **Setup** and retry the download or choose **Verify and repair models**. Check Terminal for details. For a source build, rerun `pnpm speech` after worker changes. |
| Claude won't start | Check `claude auth status --text` in the terminal that starts Mobber. Use your Claude subscription login. The app skips API-key authentication. |
| **Choose a model** or **Unavailable** | Check `ollama list` or your Claude sign-in in the terminal running Mobber. Return to the operator window to refresh the lists. [Discovery caches results](docs/README.md#adding-a-model) for up to five minutes. Pick another available model or wait for the saved choice to return. |
| **Check unavailable** | Open **Corrections** for details. Check local installation or Claude usage limits, then use refresh to retry. Recording and manual editing can continue. |
| The projector window doesn't open | Allow pop-ups for the local site. Set the second display to extend your desktop, then move the new window onto it. |

### Check transcription performance

Select the floating **Geeks** button in the bottom-right corner of the operator window. The panel opens above it. Press Escape to close it. The panel tracks successful speech batches over the last 30 minutes of recording, even while closed. Reloading or switching sessions clears the measurements. They stay out of the projector, saved sessions, exports and Claude requests.

- **Real-time factor** divides processing time by the batch’s audio duration. Processing both inputs in 1.5 seconds for the same 10 seconds of conversation gives 0.15×. Processing includes local requests and speaker matching. It excludes the time spent collecting audio and waiting in the queue. **P95** shows the 95th percentile across recent batches. Model startup and short batches on pause can cause spikes.
- **Pending** counts unfinished batches, including the one being processed. **Queue depth** shows how many batches were ahead of each new one. Each bar represents one batch, oldest first. Sustained factors above 1× or increasing queue waits indicate that transcription is falling behind.
- **Worker memory** is the speech process’s resident memory at its last response. If an older worker shows a dash, run `pnpm speech` after finishing the session and stopping the server, then restart Mobber.

### Using Whisper

Hover over **Local transcription** to see the models used for the latest clip. [Cohere and Nemotron](reports/Local%20speech%20experiments.md) run locally by default. If the pair cannot load, the worker uses Whisper small.en and SpeakerKit. If Cohere fails to decode a clip or reaches its token limit, Whisper retries that clip with the same Nemotron speaker history.

To skip the larger downloads on a fresh Mac, use the [original speech pipeline](BENCHMARK.md) for setup and startup. Keep the override on subsequent starts.

```sh
MOBBER_WHISPER_MODEL=small.en pnpm speech
MOBBER_WHISPER_MODEL=small.en pnpm start
```

The experimental `medium.en` override works the same way and needs its own setup. To switch to the default models, run `pnpm speech` and `pnpm start` without the override.

## The room board

**Open example board** starts a separate, editable session with fictional decisions and a diagram. **Try a sample discussion** only adds three fictional speakers to an empty transcript. Use the latter to practise building the design from scratch.

The left side of the laptop shows the board. Use the pencil beside **Discussing now** to set a topic or pick an open question. Use the plus buttons to record a decision, question or risk.

Choose a layout in the top bar. The live projector follows your choice. Changing layout leaves the design and any slide on screen alone.

- **Split** starts with the proposal on the left and three compact lists on the right. Drag the divider left or right to change the width of the diagram.
- **Grid** gives the proposal and each list a quarter of the board. The wider rows help when questions run long.
- **Columns** draws the flow across the top with three lists side by side below it. Drag the divider up to see more highlights or down for a larger diagram.

To resize with the keyboard, focus the divider with Tab and use the arrow keys. Home and End set the smallest and largest sizes. The projector follows the proportions without showing the handle. Split and Columns each keep their own size until you reload.

Each heading shows the total. Scroll a list to see older items, or focus it with Tab and use the arrow keys. The board previews up to two lines per item. Read the full wording in **Design** or **Decisions**. Reloading returns to Split. On phone-sized screens the lists stack, and the layout buttons appear when sharing to control the projector.

**Add flow** creates an architecture item. Type short names separated by arrows, for example `Account service -> Outbox -> Event bus -> Billing, CRM`. Use two to four steps, up to 35 characters per name and up to three final destinations. Mobber draws the most recently added matching flow. You can preview it before saving. With no flow, the board shows proposal text or the problem and other design context.

**Share live board** opens the read-only projector and follows saved board changes, including restorations, approved decisions, the topic, recording status and last checkpoint time. Private notes, transcripts, drafts and suggested edits stay on the laptop. **Show on projector** temporarily replaces the board with the selected answer, document or decision. **Show board** resumes live sharing. **Clear screen** or switching sessions returns the projector to standby.

## Run a design session

1. Use **Sessions → New session** for the meeting. Edit the title, set a discussion topic and capture the problem or constraints you already know.
2. Select **Share live board** and move the new window onto the second screen.
3. Get agreement to record and check your team's policy on sharing design text. While paused, select **Introduce speakers**. Enter a distinct name, select **Record introduction** and have that person speak alone from their seat for about ten seconds. Wait for the tick, then repeat for each participant. Pick **Done**. The introductions are optional.
4. Start recording. Watch the level meter. Entries arrive in batches of about 10–18 seconds plus processing time. **Pause** releases the selected inputs and processes the last clips locally. Wait for pending clips before a checkpoint. You can also type or paste notes below the transcript. Check names and technical terms with the pencil or [Corrections](#5-enable-transcript-corrections-optional).
5. At a natural pause, select **Checkpoint** to recap changes and surface the next question. Or choose **Ask Claude** to explore a question in your own words, with shortcuts for **Summarise**, **Challenge**, **Prototype** and **Draft ADR**. You can use either independently. A prototype is a code example for review. Mobber cannot run it.
6. Use **Preview text** to inspect the request. **Send to Claude** submits this request to Anthropic. Remote corrections have their own controls. Review proposed edits before applying them. **Record decision → Approve decision** adds what the team agreed to the decision log.

### Link sources for Claude

Claude can read files, folders and MCP servers such as Linear, GitHub and Notion while it answers. You add a source once. It stays on this Mac, and each session chooses which sources are on.

1. Select **Sources** beside the session title.
2. Choose **File or folder** and pick it in the macOS window. Or choose **MCP server**, pick one from your Claude setup or paste its address, then paste a read-only token. Mobber keeps the token in your Keychain.
3. For a server, choose the tools that Claude can use. Tools that make changes stay off.
4. Tick or clear a source to turn it on or off in this session. New sessions start with the same choice.

**Ask Claude → Briefing** summarises what the sources say before the meeting starts. For **Challenge**, **Investigate in depth** checks the code, past decisions and tickets separately first. It is slower and uses more of your subscription. Expand a reference under an answer, challenge or change to see the lines Claude opened.

What Claude reads goes to Anthropic, including secrets that someone committed to a repo. Claude cannot open `.env` files, `.git` or files that Git ignores in a linked folder. See [Linked sources](docs/sources.md) for the limits.

## Living design document

Each session has one working document. Use **Design → Add item** to capture the problem, requirements, constraints, proposed architecture, assumptions, open questions and risks. Use the pencil to edit an item, move it to another section or remove it. All of this works without Claude.

### Try a checkpoint and a challenge

1. Start a sample discussion and select **Checkpoint → Send to Claude**. If Claude proposes changes, open **Review design changes**. Expand a transcript reference to check the speaker, time and wording. A reference points to the current transcript and can still be a poor match.
2. Edit the wording, leave the points you want checked and select **Apply**. That creates one version and dismisses unchecked suggestions. Close the review to defer it. Your draft and selections stay available from **Design** and **History**, even after reloading.
3. Select **Ask Claude → Challenge → Send to Claude**. You can do this straight after applying the checkpoint, even with zero new transcript lines. Claude returns up to three risks, each with a question and a suggested test.
4. Close the answer. Use **Reopen** straight away or find it later in **History** in the same session, browser profile and port. Older challenges appear as one response because they were saved as free text.
5. Choose **Add to risks** or **Add to open questions**, edit the wording, then select **Add to design**. Each addition creates a version and updates any live board. **Explore further** drafts an editable follow-up. Only **Send to Claude** sends it.
6. **Dismiss** hides a challenge from the review and future slides. Use **Undo dismissal** to bring it back. The original stays in History. Dismissing leaves saved design items and any slide already on screen alone.
7. Open **Design → Version** to inspect changes or restore an earlier version. Restoring adds a new version, so you can reverse it. Approved decisions stay in the decision log throughout. Applying an edit or sharing a design never approves a decision.

If you correct a cited line or change an item that a suggestion would replace or remove, Mobber blocks that suggestion. Review the remaining changes or ask for a new checkpoint. Corrections leave previously accepted text alone. Check its sources and edit it if needed.

### What travels with the document

Checkpoints and questions continue the same Claude conversation by default. Both include the title, topic, current working design, approved decisions, task and focus. **Preview text** shows the outgoing text. The number beside it counts the transcript lines included in that request, so a zero can still send the whole design. After the first reply, open **Advanced context** to change what Claude sees.

| Conversation | What Claude sees alongside the design |
| --- | --- |
| Continue this conversation | Earlier exchanges in this conversation, plus new or edited lines. |
| Fresh start with the design | Only new or edited lines. Useful for a second opinion once the design has a version. |
| Fresh start with the full transcript | Every transcript line, without earlier Claude replies. Useful for revisiting the original discussion or recovering from a failed resume. |

After a successful fresh start, follow-ups continue in the new conversation. You can still read earlier replies in **History**.

**Show on projector** in Design shares a snapshot of the current document and approved decisions. Share again to refresh it. The download icon beside **Design document** exports those same contents as Markdown. Both name the evidence for each item: the speaker and time of its transcript lines, and any [linked source](#link-sources-for-claude). **Export** in the top bar also includes the transcript, checkpoint actions, focus text and original answers, including dismissed challenges. Neither file contains the revision history or the pending edit list.

## Speaker names

Click a numbered label, type or choose a name and select **Save name**. You can do this while recording. If the name is already in use, Mobber asks whether to merge the speakers.

- If **Speaker 1** is already **Chris** and **Speaker 4** is the same person, save **Chris** for **Speaker 4** and choose **Merge**. Both labels will show **Chris** for past entries and future matches in this session.
- If two people are called Chris, choose **Cancel** or press Escape. The editor stays open so you can use a distinct name such as **Chris B**.

Consecutive clips with the same name and audio source appear as one growing paragraph with the first timestamp. To move just one paragraph, click its speaker label and choose a name under **Assign only this paragraph to**. Other entries and future matches keep their labels. You can also assign **Unknown** entries this way. Notes stay separate.

To correct just one clip, use the pencil, select the section by time and edit the speaker or text. Choosing an existing name links the clip to that speaker. Exports and checkpoints retain the original clip timestamps.

An introduction pairs the name you type with a local voice reference. SpeakerKit checks for a single clear voice and Nemotron associates its track with that person. Introductions skip transcription and stay out of checkpoints. Use **Speakers** to see the active names. To replace a sample, enter the same name and choose **Record again**. A failed attempt leaves the previous reference intact.

A numbered speaker means Mobber couldn't confidently match a voice to an introduction. A change in pitch or a background voice can both produce this label. Tick **Rename this voice throughout the session** in the pencil editor only if every line with that voice should use the new name. This also asks before merging. **Unknown** has no voice reference, so you can only correct those entries individually. Corrections appear in the next checkpoint. Reassigning text leaves voice recognition unchanged.

Nemotron tracks up to eight voices across clips, including after **Pause** and **Resume**. With introductions active, a new numbered speaker needs at least three seconds of speech in a clip. Shorter replies can still match a known voice or appear as **Unknown**. When an introduced voice appears to split in mid-sentence, Mobber checks its voice reference before issuing a new number.

## Local data and limitations

- The server listens on loopback. Microphone and system audio samples go to a local Swift process. Mobber does not save raw recordings. Speaker history and voice references stay in process memory until another session supplies audio or the process exits. After that, repeat introductions. Names and existing transcripts remain in browser storage.
- Attribution is an estimate. A close match between two names can appear as **Unknown**. Short turns, similar voices, overlapping speech and changes of microphone position can still cause mistakes.
- This POC uses English speech and the browser's default microphone. Rehearse with two people in the actual room. Check names and technical terms. Speech can be missed at clip boundaries. Unsaved audio is lost if the tab closes or processing fails.
- Sessions, design versions, pending reviews and Claude session IDs use this browser's local storage. Space is limited. Export before clearing site data or if you see a save warning. Claude Code stores checkpoint and question history. Checkpoints, questions and opt-in Claude corrections send text to Anthropic and count against the signed-in account’s usage. Remote corrections run once per request or on the schedule you enable for the current session.
- Vue 3 and TypeScript render the operator and projector views. The local Node server runs the speech worker, a private Ollama process for local corrections and the installed Claude CLI. Claude has no tools unless you [link a source](#link-sources-for-claude). [Conversation branching](conversation-branching.md) is future work.

## Build a CLI archive or static demo

Run these commands from a checkout after installing dependencies.

- On an Apple silicon Mac, `pnpm pack:cli` builds the UI and Mac executables, bundles the server as JavaScript and writes `.mobber/chrisbruford-mobber-0.1.0.tgz`. Give the archive to operators. It contains no models, credentials or sessions. Run `pnpm test:cli` to install it offline in a temporary directory and check startup, assets and request restrictions. Neither command publishes anything.
- `pnpm build:demo` writes a tour-only site to `.mobber/demo/`. Serve that directory over HTTPS or preview locally with `pnpm exec vite preview --outDir .mobber/demo --host 127.0.0.1`. Use a dedicated origin for a hosted demo. The tour runs entirely in the browser with fictional data. Exiting resets it.

## Checks

Run `pnpm test` for session, correction, model discovery, checkpoint, linked source and document tests. Run `pnpm build` for the type-checked production build.

For an optional browser walkthrough, install [agent-browser](https://github.com/vercel-labs/agent-browser) with Chromium and run `pnpm test:design`. It starts a separate local preview with a fictional discussion and scripted Claude replies. It checks model selection, correction review and undo, projector privacy, editing, reload, a second checkpoint, restore, retry, discard and session isolation. It needs no microphone, speech models or Claude account.

- `pnpm test:design --screenshots` saves operator and projector views in `.mobber/tour/`, including the context choices and challenge review.
- `pnpm test:design --record` records the walkthrough in `.mobber/tour/design.mp4` and requires ffmpeg.

See [Working on Mobber](AGENTS.md) for testing guidance and the shared project skills.

`pnpm test:sources` checks linked sources with the real Claude CLI, your Keychain and fictional files. It takes about a minute and uses some of your Claude subscription.

After speech setup, `pnpm test:speech` uses macOS voices Samantha and Daniel plus ffmpeg to check that names stick across different clip lengths, speaker changes and interrupted sentences. It also checks sample rejection, ambiguous voices and session isolation. Run `MOBBER_WHISPER_MODEL=small.en pnpm test:speech` to check the fallback. Neither speech test records the room.

For a hardware check, run `pnpm test:call` after speech setup. This verifies the production configuration without opening a system-wide recording. A separate test tap mixes two quiet, generated sounds, checks for both tones and sends the synthetic speech to the local worker. If macOS permission takes longer than playback, approve access and rerun the check. Use [the system audio rehearsal](#system-audio-on-macos-experimental) to validate your actual meeting setup.
