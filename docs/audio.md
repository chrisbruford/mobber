# From audio to attributed text

[Engineering guide](README.md) · [Transcript corrections](corrections.md) · [Checkpoint snapshots](checkpoints.md) · [Speech setup](../README.md#quick-start)

Start at [`useAudio()`](../src/audio.ts). The browser owns the recording clock and decides when a clip is ready. Node passes each clip to a persistent Swift worker. The worker returns words grouped into speaker turns with times relative to that clip. The browser adds the window’s start time and appends the turns to the session.

## One window, two inputs

This is the path for **Mic + system audio** when both inputs contain speech. A single-source recording uses just the corresponding path.

```mermaid
sequenceDiagram
    participant Mic as Mic worklet
    participant UI as audio.ts
    participant Node as Node
    participant Tap as Audio tap
    participant Swift as MobberSpeech
    UI->>Node: POST /system-audio
    Node->>Tap: Launch helper
    par Microphone
        Mic-->>UI: 100 ms frames
    and Playback
        Tap-->>Node: Float32 samples
        Node-->>UI: Binary stream
        UI->>UI: Reassemble frames
    end
    UI->>UI: Close window
    loop Each voiced source in sequence
        UI->>Node: POST /speech
        Node->>Swift: Session, source and base64 audio
        Swift-->>Node: JSON with clip-relative turns
        Node-->>UI: Turns and metrics
    end
    UI->>UI: Sort and append
```

### Capture and framing

- **Mic.** [`audio.ts`](../src/audio.ts) requests a mono microphone with browser echo cancellation. A 16 kHz audio context runs [`public/mic.js`](../public/mic.js). The worklet posts 1,600 samples per frame and flushes the final partial frame on pause.
- **Playback.** [`AudioTap.swift`](../speech/CallAudio/AudioTap.swift) creates a private global Core Audio tap on macOS 14.2+. It leaves playback audible, mixes to mono and converts to 16 kHz Float32. [`server.ts`](../server.ts) pipes stdout to the browser. HTTP chunks can end in the middle of a float, so [`unpack()`](../src/streams.ts) assembles exactly 6,400 bytes per complete frame.
- **Both.** Mobber keeps two buffers. The browser waits for the system stream before enabling the mic. The tap includes audio from other applications. Browser echo cancellation can help with speaker leakage. Mobber has no cross-source deduplication, so a remote voice picked up acoustically can appear twice.

### Windowing and ordering

`receive()` counts complete frames available across **all** selected sources. After 100 frames it can flush if each source has been quiet for at least three frames. It flushes at 180 frames regardless. Pause releases the inputs and flushes the tail. The usual window is therefore 10–18 seconds. A clip needs at least 4,000 samples and a peak absolute amplitude above 0.003 to enter the speech queue. Silence still advances the recording clock.

`flush()` advances the clock by the **longest** input duration. Both sources share the same start offset. A promise chain processes windows in order and sends the voiced inputs within each window serially. This lets a single worker retain speaker state while the browser continues collecting audio.

For example, take a window starting at 60 seconds with ten seconds from each input. The microphone returns a turn at +4 s. System audio returns a turn at +1 s. The browser appends the system turn at 61 s, then the mic turn at 64 s. The next window begins at 70 s. Earlier transcript lines keep their positions because a pending [design review](checkpoints.md#how-a-proposal-becomes-a-revision) may already cite them.

## The worker boundary

[`speech.ts`](../speech.ts) launches the packaged `MobberSpeech` executable or `speech/.build/release/MobberSpeech` in a checkout on first use. Each request occupies one line on stdin. The optional speaker UUID identifies an introduction. A `:call` suffix selects the system track. Angle brackets below stand for values.

```text
<session-uuid> <base64-float32-samples>
<session-uuid>:call <base64-float32-samples>
<session-uuid> <speaker-uuid> <base64-float32-samples>
```

[`main.swift`](../speech/Sources/MobberSpeech/main.swift) writes one JSON response per line on stdout. Keep diagnostic logging on stderr. The bridge reads responses in request order and allows one in flight. It kills a worker that exceeds 90 seconds. A later clip starts a new worker if the previous one exited.

| Question | Implementation |
| --- | --- |
| What was said? | [`Transcript.swift`](../speech/Sources/MobberSpeech/Transcript.swift) uses Cohere Transcribe 2 2B through FluidAudio for English text and word timings. If decoding fails or a window hits the decoder cap, the worker tries WhisperKit for that clip. |
| Who spoke when? | [`Tracker.swift`](../speech/Sources/MobberSpeech/Tracker.swift) carries Nemotron 3 fast32 state between clips. It sums speaker activity across each timed word, then `Transcript.attribute` joins adjacent words with the same ID. A sole identified speaker can receive the whole text. |
| Which speaker is that? | [`Voices.swift`](../speech/Sources/MobberSpeech/Voices.swift) uses SpeakerKit voice vectors to validate introductions and help check a suspected split. With the fallback pipeline it also matches clip-local clusters across clips. The browser maps opaque IDs to display names. |

The microphone and playback trackers share model weights and keep **separate** histories, including separate voice profiles. An introduction on one source does not automatically enrol that person on the other.

### Introductions and corrections

An introduction captures up to ten seconds from one source and posts to `/speakers`. SpeakerKit looks for at least three seconds from the main speaker and rejects a second speaker lasting half a second or more. With Nemotron active the worker must also bind the ID to a dominant track. The browser records the name only after success. Introduction audio creates no transcript turns.

A new anonymous Nemotron track needs 120 active 10 ms frames in the clip, or 300 when introductions exist on that source. Short replies can match an existing track or remain **Unknown**. A suspected split of one enrolled speaker triggers an extra SpeakerKit check under the conditions in `Tracker.attribute()`. If attribution fails or word timings cannot account for the decoded text, Mobber preserves the original text with a warning.

[`Transcript.vue`](../src/Transcript.vue) and [`session.ts`](../src/session.ts) offer three manual corrections. None needs a language model.

| Operation | Effect |
| --- | --- |
| Name a numbered speaker | Updates `names[id]` for past and future turns with that ID. Reusing a name requires confirmation, including when renaming a voice in the clip editor. A merge keeps both IDs and gives them the same name. The worker gets no new voice sample. |
| Move a paragraph | Reassigns only its underlying turns. The original voice can still be recognised elsewhere. |
| Edit a clip | Corrects wording or speaker on one turn. The display groups adjacent matching names from the same source, keeping notes and unknown turns separate. |

These operations preserve the underlying line numbers. The next checkpoint or question compares the rendered line, including the resolved name, with the last successful snapshot.

### Check a technical term

After the browser appends the turns, [Corrections](corrections.md) can check their wording with an installed Ollama model or a Claude model chosen by the operator. The same check can include typed notes. It works from numbered text and selected dictionary rules. Audio, voice references and speaker metadata stay out of the request.

Checks start off. Refresh checks recent text. The switch schedules checks that can include earlier lines and continue after **Pause**. Look for the shield beside the correction model to confirm a local check. The **Local transcription** indicator describes only the speech worker.

An accepted suggestion edits one turn and records a preference. A manual edit leaves the dictionary alone. Both preserve the first wording for **Original wording** in the clip editor. Text edits leave voice recognition and speaker assignments alone.

## Diagnose a recording

| Symptom | First place to check |
| --- | --- |
| Audio appears late | **Geeks** shows processing time divided by the window duration. Queue wait is separate. Sustained factors above 1× mean processing takes longer than capture. See [the metrics](../src/diagnostics.ts) and [panel](../src/SpeechStats.vue). |
| Capture pauses | `receive()` stops when sources diverge by more than 20 frames or unfinished batches exceed four. `readCall()` treats a four-second gap in stream reads as a stall. A failed speech request reports a lost clip and pauses capture. There is no saved recording to replay. |
| A name remains but recognition stopped | Check active IDs via `GET /speakers`. The worker resets on audio from a different session or process exit. Repeat the introduction on the right source. |
| The engine changed | A runtime failure to initialise the primary pair selects WhisperKit and SpeakerKit. An individual Cohere failure can still leave Nemotron active. `MOBBER_WHISPER_MODEL=small.en` or `medium.en` explicitly selects the fallback pipeline. |

[`pnpm speech`](../package.json) builds the Swift package, runs [model fetching](../setup.ts) and invokes `--setup`. Setup surfaces primary model load errors. [`pnpm call`](../package.json) builds the separate tap executable. Use the [stream tests](../test/streams.test.ts) for framing, [synthetic speech tests](../test/speech.check.ts) for speaker behaviour and the [replay guide](../test/LocalSpeech/README.md) for accuracy experiments.
