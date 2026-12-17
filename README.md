# Mobber

[Product vision](VISION.md) · What someone walking into a design session halfway through should see on the wall.

Mobber helps an engineering team run a design session from one laptop. It transcribes the discussion locally, tracks speakers and keeps a [living design document](#living-design-document). At checkpoints, Claude can suggest edits for the operator to review. A separate projector window shows only what the operator shares.

## Quick start

Only the operator needs to install Mobber. **For live transcription, use an Apple silicon Mac with macOS 14 or newer.** The speech worker uses Apple Core ML. You can try the sample discussion and type notes without downloading speech models, signing in to Claude or connecting a second screen.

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

Select **Try a sample discussion**. You should see a transcript with three speakers. Try **Design → Add item** to capture a requirement by hand. Choose **Checkpoint → Summarise → Preview text** to inspect a checkpoint locally. Only **Send to Claude** sends it to Anthropic.

Press **Control+C** in Terminal to stop the server. To start it again, run `pnpm start` from the `mobber` folder. Run all remaining commands from that folder too.

### 3. Enable live transcription

Stop the server first. Check for Apple silicon (`arm64`), Swift 6 or newer, and Python 3.9 or newer. If needed, update the Command Line Tools and install [Python for macOS](https://www.python.org/downloads/macos/).

```sh
uname -m
swift --version
python3 --version
```

Allow about **8 GB of free space** for dependencies, the build and speech models. The first setup needs internet access to GitHub and Hugging Face. It can take several minutes.

```sh
pnpm speech && pnpm start
```

Setup builds the Swift worker, then downloads and verifies Cohere Transcribe 2 2B and Nemotron 3 fast32 in `.mobber/models/` (about 4.3 GB). Whisper small.en and SpeakerKit use the Hugging Face cache under Documents. Allow Terminal access to Documents if macOS asks. Both model pairs should report that they are ready before the server starts. Repeat `pnpm speech` after changes to the speech worker.

**Check the microphone.** Open Mobber, choose **Sessions → New session**, then **Start recording → Start microphone**. Allow Chrome to use the microphone. Speak a sentence and select **Pause**. The level meter should move while you speak. Once the clip finishes processing, you should see your words and the model names. The first clip can take longer while the models load.

### 4. Enable Claude checkpoints (optional)

Stop the server with **Control+C** and install the [Claude Code CLI](https://code.claude.com/docs/en/quickstart) on the operator's laptop. Sign in with a Claude subscription that includes Claude Code. Skip the login command if you're already signed in.

```sh
claude --version
claude auth login
claude auth status --text
pnpm start
```

In a new session, select **Try a sample discussion → Summarise → Preview text**. Check the text, close the preview and select **Send to Claude**. The reply and any proposed design changes appear in the operator window. Mobber uses the signed-in subscription and requires no API key. Use a recent Claude Code release with structured output support. We tested with 2.1.350.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| `pnpm` is missing or npm denies a global install | Replace `pnpm` in each command with `npx pnpm@10.34.9`, for example `npx pnpm@10.34.9 start`. |
| Port 4317 is in use | Stop the other server or run `PORT=4320 pnpm start` on macOS and open [http://127.0.0.1:4320/](http://127.0.0.1:4320/). Sessions are specific to the browser profile and port. Return to the original address to see previous sessions. |
| The level meter stays flat | Check Chrome's microphone permission for the local site, [macOS microphone access](https://support.apple.com/guide/mac-help/control-access-to-the-microphone-on-mac-mchla1b1e1fe/mac) for Chrome and the selected input device. |
| Speech is unavailable | Stop the server, rerun `pnpm speech` and check for download or build errors. Run `pnpm start` after setup succeeds. |
| Claude won't start | Check `claude auth status --text` in the terminal that starts Mobber. Use your Claude subscription login. The app skips API-key authentication. |
| The projector window doesn't open | Allow pop-ups for the local site. Set the second display to extend your desktop, then move the new window onto it. |

### Using Whisper

The transcript shows the models used for the latest clip. [Cohere and Nemotron](reports/Local%20speech%20experiments.md) run locally by default. If the pair cannot load, the worker uses Whisper small.en and SpeakerKit. If Cohere fails to decode a clip or reaches its token limit, Whisper retries that clip with the same Nemotron speaker history.

To skip the larger downloads on a fresh Mac, use the [original speech pipeline](BENCHMARK.md) for setup and startup. Keep the override on subsequent starts.

```sh
MOBBER_WHISPER_MODEL=small.en pnpm speech
MOBBER_WHISPER_MODEL=small.en pnpm start
```

The experimental `medium.en` override works the same way and needs its own setup. To switch to the default models, run `pnpm speech` and `pnpm start` without the override.

## Run a design session

1. Edit the session title. Select **Try a sample discussion** for a rehearsal. Use **Sessions** to create a clean session for the meeting.
2. Select **Projector** and move the new window onto the second screen. Only content you explicitly show appears there. **Clear screen** returns it to standby.
3. Get agreement to record and check your team's policy on sharing design text. While paused, select **Introduce speakers**. Enter a distinct name, select **Record introduction** and have that person speak alone from their seat for about ten seconds. Wait for the tick, then repeat for each participant. Pick **Done**. The introductions are optional.
4. Start recording. Watch the level meter. Entries arrive in batches of about 10–18 seconds plus processing time. **Pause** releases the mic and processes the last clip locally. Wait for pending clips before a checkpoint. You can also type or paste notes below the transcript.
5. Choose a checkpoint, optionally give it a focus and select **Preview text**. **Send to Claude** streams the reply to the operator. A prototype is a code example for review. Mobber cannot run it.
6. Review any proposed design changes. Use **Show on projector** when you want the room to see the answer or the working design. **Record decision → Approve decision** adds what the team agreed to the decision log.

## Living design document

Each session has one working document. Use **Design → Add item** to capture the problem, requirements, constraints, proposed architecture, assumptions, open questions and risks. Use the pencil to edit an item, move it to another section or remove it. All of this works without Claude.

### Try two checkpoints

1. Start a sample discussion and send **Summarise**. If Claude proposes changes, open **Review design changes**. Expand a transcript reference to check the speaker, time and wording. A reference points to the current transcript and can still be a poor match.
2. Edit the wording, leave the points you want checked and select **Apply**. That creates one version and dismisses unchecked suggestions. Close the review to defer it. Your draft and selections stay available from **Design** and **History**, even after reloading.
3. Add a note to the transcript, for example “We can only keep seven days of events. Use snapshots for longer outages.” Send **Challenge**. If you kept the original 30-day proposal, look for a revision showing the old and new wording. Responses vary. A checkpoint can also return just an answer.
4. Open **Design → Version** to inspect changes or restore an earlier version. Restoring adds a new version, so you can reverse it. Approved decisions stay in the decision log throughout. Applying an edit or sharing a design never approves a decision.

If you correct a cited line or change an item that a suggestion would replace or remove, Mobber blocks that suggestion. Review the remaining changes or ask for a new checkpoint. Corrections leave previously accepted text alone. Check its sources and edit it if needed.

### What travels with the document

Every checkpoint includes the title, current working design, approved decisions, task and focus. **Preview text** shows the outgoing text. The number beside it counts transcript lines, so a zero can still send the whole design. After the first reply you can choose how to continue.

| Conversation | Transcript sent |
| --- | --- |
| Continue with Claude | New or corrected lines. Claude can still see earlier answers and proposals in this conversation. |
| New · Design + new or edited lines | Start fresh with only new or corrected lines. Available once the design has a version. Useful when a long conversation has drifted. |
| New · Full transcript | Start fresh with every line, for example after a failed resume or when you need to revisit the original evidence. |

**Show on projector** in Design shares a snapshot of the current document and approved decisions. Share again to refresh it. The download icon beside **Design document** exports those same contents as Markdown. **Export** in the top bar also includes the transcript, checkpoint actions, focus text and answers. Neither file contains the revision history or the pending edit list.

## Speaker names

If someone joins without an introduction, click their numbered label (even if **Speaker 1** is the only speaker), type a distinct name and choose **Save name**. This updates every entry for that voice and uses the name whenever Mobber matches it again in this session. You can do this while recording. **Unknown** has no voice reference, so you can only correct those entries individually.

Consecutive clips from the same speaker appear as one growing paragraph with the first timestamp. To move a paragraph, click its speaker name and choose who said it. For example, choose **Speaker 2** and then **Chris** to join that paragraph to Chris’s surrounding text. Other Speaker 2 entries stay as they were. **Unknown** entries can also be assigned to a speaker. Notes stay separate.

To correct just one clip, use the pencil, select the section by time and edit the speaker or text. Choosing an existing name links the clip to that speaker. Exports and checkpoints retain the original clip timestamps.

An introduction pairs the name you type with a local voice reference. SpeakerKit checks for a single clear voice and Nemotron associates its track with that person. Introductions skip transcription and stay out of checkpoints. Use **Speakers** to see the active names. To replace a sample, enter the same name and choose **Record again**. A failed attempt leaves the previous reference intact.

A numbered speaker means Mobber couldn't confidently match a voice to an introduction. A change in pitch or a background voice can both produce this label. Tick **Rename this voice throughout the session** in the pencil editor only if every line with that voice should use the new name. Corrections appear in the next checkpoint. Reassigning text leaves voice recognition unchanged.

Nemotron tracks up to eight voices across clips, including after **Pause** and **Resume**. With introductions active, a new numbered speaker needs at least three seconds of speech in a clip. Shorter replies can still match a known voice or appear as **Unknown**. When an introduced voice appears to split in mid-sentence, Mobber checks its voice reference before issuing a new number.

## Local data and limitations

- The server listens on loopback. Microphone samples go to a local Swift process. Mobber does not save raw recordings. Speaker history and voice references stay in process memory until another session supplies audio or the process exits. After that, repeat introductions. Names and existing transcripts remain in browser storage.
- Attribution is an estimate. A close match between two names can appear as **Unknown**. Short turns, similar voices, overlapping speech and changes of microphone position can still cause mistakes.
- This POC uses English speech and the browser's default microphone. Rehearse with two people in the actual room. Check names and technical terms. Speech can be missed at clip boundaries. Unsaved audio is lost if the tab closes or processing fails.
- Sessions, design versions, pending reviews and Claude session IDs use this browser's local storage. Space is limited. Export before clearing site data or if you see a save warning. Claude Code stores its own conversation history. Checkpoints send text to Anthropic and count against the signed-in account's usage. Claude runs only when the operator sends a checkpoint.
- Vue 3 and TypeScript render the operator and projector views. The local Node server runs the speech worker and the installed Claude CLI with tools disabled. [Conversation branching](conversation-branching.md) is future work.

## Checks

Run `pnpm test` for session, checkpoint and document tests. Run `pnpm build` for the type-checked production build.

For an optional browser walkthrough, install [agent-browser](https://github.com/vercel-labs/agent-browser) with Chromium and run `pnpm test:design`. It starts a separate local preview with a fictional discussion and scripted Claude replies. It checks editing, reload, a second checkpoint, restore, retry, discard and session isolation. It needs no microphone, speech models or Claude account.

- `pnpm test:design --screenshots` saves five screenshots in `.mobber/tour/`.
- `pnpm test:design --record` records the walkthrough in `.mobber/tour/design.mp4` and requires ffmpeg.

See [Working on Mobber](AGENTS.md) for testing guidance and the shared project skills.

After speech setup, `pnpm test:speech` uses macOS voices Samantha and Daniel plus ffmpeg to check that names stick across different clip lengths, speaker changes and interrupted sentences. It also checks sample rejection, ambiguous voices and session isolation. Run `MOBBER_WHISPER_MODEL=small.en pnpm test:speech` to check the fallback. Neither speech test records the room.
