# Mobber

A single-operator design session on one Mac. Keep the transcript and checkpoint controls on your laptop. Move the projector window to the room display using an extended desktop.

## Run

Use an Apple silicon Mac with macOS 14 or newer, Swift 6 command line tools, Python 3.9+, Node 24+, pnpm 10 and Claude Code signed in with a subscription. From this folder run

```sh
pnpm install --frozen-lockfile
pnpm speech
pnpm start
```

The speech setup builds a Swift worker. It downloads and verifies Cohere Transcribe 2 2B and Nemotron 3 fast32 under `.mobber/models/` (about 4.3 GB). SpeakerKit and Whisper small.en use the Hugging Face cache under Documents. Repeat setup after a speech code change, then restart the server. For subsequent runs use `pnpm start`. Open [Mobber](http://127.0.0.1:4317/) in Chrome. Use one operator tab. The sample and manual notes work without speech setup.

The transcript shows the models used for the latest clip. [Cohere and Nemotron](reports/Local%20speech%20experiments.md) run locally by default. If the pair cannot load, the worker uses Whisper small.en and SpeakerKit. If Cohere fails to decode a clip or reaches its token limit, Whisper retries that clip with the same Nemotron speaker history.

To use the [original speech pipeline](BENCHMARK.md), run `MOBBER_WHISPER_MODEL=small.en pnpm start`. On a fresh machine, setting that variable for `pnpm speech` too skips the larger downloads. The experimental `medium.en` override works the same way and needs its own setup.

## First run

1. Edit the session title. Select **Try a sample discussion** for a rehearsal. Use **Sessions** to create a clean session for the meeting.
2. Select **Projector** and move the new window onto the second screen. Only content you explicitly show appears there. **Clear screen** returns it to standby.
3. Get agreement to record and check your team's policy on sharing design text. While paused, select **Introduce speakers**. Enter a distinct name, select **Record introduction** and have that person speak alone from their seat for about ten seconds. Wait for the tick, then repeat for each participant. Pick **Done**. The introductions are optional.
4. Start recording. Watch the level meter. Entries arrive in batches of about 10–18 seconds plus processing time. **Pause** releases the mic and processes the last clip locally. Wait for pending clips before a checkpoint. You can also type or paste notes below the transcript.
5. Choose a checkpoint, optionally give it a focus and select **Preview text**. **Send to Claude** streams the reply to the operator. Follow-ups reuse the Claude session and send new or corrected lines, the title, approved decisions and task. If resumption fails, start a fresh conversation with the full transcript. A prototype is a code example for review. Mobber cannot run it.
6. Review the output. **Show on projector** shares it as a proposal. **Record decision** lets you enter what the team agreed. Approval is separate from projection. **Export** downloads the transcript, reviews and accepted decisions as Markdown.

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
- Session text and Claude session IDs stay in this browser's local storage. Export before clearing site data. Claude Code stores its own conversation history. Checkpoints send text to Anthropic and count against the signed-in account's usage. No model is invoked automatically.
- Vue 3 and TypeScript render the operator and projector views. The local Node server runs the speech worker and the installed Claude CLI with tools disabled. [Conversation branching](conversation-branching.md) is future work.

## Checks

Run `pnpm test` and `pnpm build` for checkpoint tests and the type-checked production build. After speech setup, `pnpm test:speech` uses macOS voices Samantha and Daniel plus ffmpeg to check that names stick across different clip lengths, speaker changes and interrupted sentences. It also checks sample rejection, ambiguous voices and session isolation. Run `MOBBER_WHISPER_MODEL=small.en pnpm test:speech` to check the fallback. Neither test records the room.
