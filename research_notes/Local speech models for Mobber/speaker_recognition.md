# Speaker recognition on Apple silicon

## What does Mobber already do, and where can an identity split?

### Takeaway

Mobber already runs a Core ML implementation of pyannote Community-1. The worker remembers reference vectors between clips but restarts diarization for each clip. Distinguish a fragmented track, a failed identity match and a word assigned to the wrong track before replacing any model.

### Cited Findings

- [Mobber’s pin](../../speech/Package.resolved) is Argmax `e9c5837`. The [pinned README](https://github.com/argmaxinc/argmax-oss-swift/blob/e9c583783b1e1d4e01b283b426401392f0bac47e/README.md#speakerkit) calls this Pyannote v4 Community-1. The [configuration](https://github.com/argmaxinc/argmax-oss-swift/blob/e9c583783b1e1d4e01b283b426401392f0bac47e/Sources/SpeakerKit/Pyannote/PyannoteConfig.swift) uses v3 segmentation/embedding assets and v4 PLDA, with [VBx clustering](https://github.com/argmaxinc/argmax-oss-swift/blob/e9c583783b1e1d4e01b283b426401392f0bac47e/Sources/SpeakerKit/Pyannote/PyannoteModelManager.swift#L139). Defaults average all final embeddings and allow [one active speaker per frame](https://github.com/argmaxinc/argmax-oss-swift/blob/e9c583783b1e1d4e01b283b426401392f0bac47e/Sources/SpeakerKit/Pyannote/PyannoteDiarizer.swift#L355). The software pin does not freeze model weights downloaded from `main`.
- [Browser capture](../../src/audio.ts#L61-L110) flushes at 10–18 seconds and can omit silent batches. [Worker](../../speech/Sources/MobberSpeech/main.swift#L23-L53) repeats each clip to 30 seconds. Below 60% detected speech, it may reanalyse isolated speech per cluster to refine vectors. [SpeakerKit resets clustering](https://github.com/argmaxinc/argmax-oss-swift/blob/e9c583783b1e1d4e01b283b426401392f0bac47e/Sources/SpeakerKit/Pyannote/PyannoteDiarizer.swift#L141). The [attribution path](../../speech/Sources/MobberSpeech/main.swift#L104-L151) skips diarization when transcription is empty, gives all text to a single matched cluster, otherwise uses the closest segment to each word midpoint. Incomplete timings or diarization failure can independently yield unnamed text.
- [Voices.swift](../../speech/Sources/MobberSpeech/Voices.swift#L20-L97) counts real speaker seconds by cluster, excluding repeated audio. Introductions accept ≥3 seconds from one voice and reject a second ≥0.5 seconds. A repeat replaces the fixed reference. A named match needs cosine ≥0.60 with a ≥0.07 lead. Close scores above that threshold stay unnamed. Lower scores can reuse anonymous IDs (normally ≥0.58 across clips, ≥0.80 for a fresh ID in this clip), or use a narrow continuity exception for a fragment under two seconds surrounded by the same recognized talker. An unmatched cluster can create a UUID after 1.2 seconds without introductions or 3 seconds with any introduction. These durations sum over the clip, even for several brief replies.
- [Mobber’s correction and storage rules](../../README.md#L30-L46) distinguish renaming a numbered voice everywhere from reassigning individual entries. Reassigning text leaves matching unchanged. [Session code](../../src/session.ts#L32-L68) uses speaker IDs for labels. [The worker](../../speech/Sources/MobberSpeech/main.swift#L74-L103) holds references in RAM and resets them on switching sessions.

### Inferences

- A one-word response can be unknown even when well transcribed. It can inherit an existing wrong anonymous ID, or belong to a longer cluster that qualifies for a new ID. Lowering all thresholds could trade fragmentation for incorrect names. A real interruption could also look like the special surrounded-fragment case.
- First compare the current matcher with a session-only version that accumulates clean, high-confidence evidence for each recurring voice before promoting an uncertain cluster to a new UUID. Keep introductions immutable, require a lead over rivals, never update from overlaps or ambiguous replies, and expire provisional candidates. As a separate test replace repeated padding with a short, bounded trailing window of real context in RAM. Emit each new word once and measure boundary errors. Forcing four speakers in each clip would assume four people actually spoke there.

### Gaps

- The existing [benchmark](../../BENCHMARK.md) excludes speaker labels. It cannot tell which of these paths dominates the observed failure.

## Which replacement is worth testing?

### Takeaway

The first different model to test is **Nemotron 3 Diarization via FluidAudio, FP16 fast32**, keeping ASR fixed. It addresses broken track continuity and overlapping activity. It emits anonymous, arrival-ordered channels. Mobber still needs a separate step to associate each channel with an introduced person.

### Cited Findings

- [NVIDIA’s model card](https://huggingface.co/nvidia/Nemotron-3-Diarization) and [paper](https://arxiv.org/abs/2611.12246) describe an eight-speaker successor to the four-speaker Streaming Sortformer. Each 10 ms frame gives eight activity probabilities. A compressed history of earlier speakers and a buffer of recent frames carry state across chunks. Chunked audio has no specified maximum duration. Nothing guarantees that a returning person will always keep their channel.
- In [NVIDIA’s same-protocol comparison](https://huggingface.co/nvidia/Nemotron-3-Diarization#ami-test-sdm), 16 AMI distant-mic meetings, 3–4 speakers, forced-aligned references, no collar, overlaps scored, 1.04 s input buffering, Nemotron 3 gave **12.80% DER versus 21.73%** for Sortformer v2.1. Exact speaker counts were worse, **14/16 versus 15/16**. On NOTSOFAR1 single-channel meetings with 5–7 speakers, DER was **15.44% versus 39.84%**. DER measures missed speech, false alarms and speaker confusion. Speaker counts alone cannot establish identity stability.
- [Fluid Inference’s Core ML conversion](https://huggingface.co/FluidInference/nemotron-3-diarization-coreml) reports M5 Pro single-stream figures for 16 AMI **headset mixes**. FP16 `fast32` (190 MB) processes 2.56 s plus 0.32 s lookahead at 179× real time, 9.53% DER, 15/16 exact counts. `low` at 1.04 s scored 9.75%, 12/16, 31×. `fast128` at 10.56 s scored 9.36%, 16/16, 546×. These are model buffering and throughput figures, excluding Mobber’s ASR, network queue and display.
- [FluidAudio’s benchmark](https://github.com/FluidInference/FluidAudio/blob/main/Documentation/Benchmarks.md#sortformer-streaming-diarization) compares older v2.1 cached streaming with independent 30.72 s windows. Speaker confusion fell from 32.7% to 2.4%, with identical misses and false alarms, DER 56.7% to 26.4%. That comparison uses a 0.25 s collar. The same document warns its `ami-sdm` loader uses the headset mix. Treat this as evidence for history, not a prediction for Mobber, which already matches across clips.
- [FluidAudio v0.18.7 implementation](https://github.com/FluidInference/FluidAudio/blob/v0.18.7/Sources/FluidAudio/Diarizer/Nemotron3/Nemotron3Diarizer.swift#L48-L170) resets on `processComplete`. Call `appendAudio` and `processBufferedAudio` on one instance. `finishStream` drains the tail and requires reset before more input. Its [streaming frontend](https://github.com/FluidInference/FluidAudio/blob/v0.18.7/Sources/FluidAudio/Diarizer/Nemotron3/Nemotron3Diarizer.swift#L298-L425) discards consumed samples. [Swift guidance](https://github.com/FluidInference/FluidAudio/blob/main/Documentation/Diarization/Nemotron3.md) supports loading local weights and serial ownership. [Package](https://github.com/FluidInference/FluidAudio/blob/main/Package.swift) specifies Swift tools 6.0 and macOS 14 or later.
- [Swift SDK](https://github.com/FluidInference/FluidAudio/blob/main/LICENSE) is Apache 2.0. [Converted weights](https://huggingface.co/FluidInference/nemotron-3-diarization-coreml#attribution--license) retain [OpenMDW 1.1](https://github.com/OpenMDW/OpenMDW/blob/main/1.1/LICENSE.OpenMDW-1.1), allowing commercial use. If redistributing retain the model licence and applicable copyright/origin notices, plus the SDK licence and applicable attribution/change notices. Other model assets carry separate terms.

### Inferences

- Feed the diarizer continuous, ordered 16 kHz mic frames in parallel with current Whisper batches. Account for omitted silence and pauses on a common sample clock. A request waiting for right context can otherwise stall the serial clip queue. Drain on stream end, clear on session change, and remap tracks from retained session references after a recording restart. Keep introductions outside the timeline. Explicitly test pause/resume and final fragments.
- Integrate activity across each word’s duration. If multiple voices compete, preserve overlap as uncertainty and skip profile updates. A single ASR stream can still miss or conflate simultaneous words. A cache cannot repair an omitted word. No room-audio archive is needed.

### Gaps

- No comparable benchmark establishes that this Core ML preset improves Mobber’s named short replies. No joint M5 Pro latency result for this pairing was measured here.

## How should names be attached and tested?

### Takeaway

Keep the participant UUID independent of a model’s channel. Match clean solo speech from a persistent channel to same-model introduction vectors. Use a confirmed channel to carry a name through brief replies, with abstention on conflicts.

### Cited Findings

- [FluidAudio’s legacy Sortformer](https://github.com/FluidInference/FluidAudio/blob/main/Documentation/Diarization/Sortformer.md#speaker-enrollment) offers per-instance `enrollSpeaker`, warming its cache and hiding enrollment from the timeline, limited to four distinct voices. [LS-EEND](https://github.com/FluidInference/FluidAudio/blob/main/Documentation/Diarization/GettingStarted.md) offers ten channels and enrollment, with reported similar-voice collisions. The same guide documents explicit WeSpeaker profile matching. [Asset provenance](https://huggingface.co/FluidInference/speaker-diarization-coreml) separates the legacy WeSpeaker weights from Community-1.
- A genuinely different verifier is [CAM++ v2](https://huggingface.co/FluidInference/campplus-coreml), included in [FluidAudio 0.18.2](https://github.com/FluidInference/FluidAudio/releases/tag/v0.18.2). The vendor reports 2.85% within-meeting equal error rate on pairs from 413 isolated 3–8 s AMI headset segments, 16 participants. The card defers to the upstream licence. [SpeechBrain ECAPA-TDNN](https://huggingface.co/speechbrain/spkrec-ecapa-voxceleb) and [NVIDIA TitaNet-Large](https://huggingface.co/nvidia/speakerverification_en_titanet_large) report 0.80% and 0.66% respectively on clean VoxCeleb1 trials. These pairwise measures do not estimate open-set room attribution. [Sub3Vox, Interspeech 2025](https://www.isca-archive.org/interspeech_2025/zuo25b_interspeech.pdf) finds especially severe deterioration on one- and two-word phrases in text-independent verification.
- [Community-1](https://huggingface.co/pyannote/speaker-diarization-community-1) offers local offline inference, speaker count bounds and both overlapping and exclusive outputs. Published AMI DER is 19.9% distant-mic and 17.0% headset, with overlap and no collar. [NVIDIA’s forced references](https://github.com/nttcslab-sp/diar-forced-alignment) and [pyannote’s setup](https://github.com/pyannote/AMI-diarization-setup) can differ. Avoid subtracting these scores. [Nemotron 3.5 Transcribe Lite](https://github.com/FluidInference/FluidAudio/blob/main/Documentation/ASR/NemotronTranscribeLite.md) combines batch ASR with offline Nemotron diarization, reporting 28.7% cpWER on one AMI headset meeting. Its numbered outputs still need matching to introductions.
- [Benchmark code](../../test/whisper_bench.py#L26-L46) discards the AMI speaker letter and [flattens worker turns](../../test/whisper_bench.py#L92-L119). ES2002a is in the [AMI training list](https://github.com/pyannote/AMI-diarization-setup/blob/main/lists/train.meetings.txt). IS1009a is in the [test list](https://github.com/pyannote/AMI-diarization-setup/blob/main/lists/test.meetings.txt). [NVIDIA](https://huggingface.co/nvidia/Nemotron-3-Diarization) lists AMI train and development in training.

### Inferences

- Start with the existing embedding path on clean spans, then compare WeSpeaker or CAM++ with both references and live speech re-embedded and calibrated together. Compare multiple clean snippets per introduction. Preserve the existing session-only ten-second workflow and the option to join without an introduction. Prefer Unknown to forced naming. Never use corrections as automatic enrollment. Lock manually corrected turns against later channel changes and preserve explicit session-wide rename.
- Replay fresh test-split single-channel room meetings and a consented live exercise. Separate introductory speech from scored speech. Include quiet or overlapping replies, returns after minutes, unintroduced guests, four and five-plus voices. Hold ASR fixed, test gold speaker spans against the verifier, then gold words/times against the diarizer, then the complete pipeline.
- Score the full meeting with a single anonymous label mapping, overlap included, no collar, reporting DER components. Separately score wrong names, named coverage, unknowns, false guest names, extra UUIDs per true person per hour, speaker switches and manual corrections. Break out <1 s, 1–3 s, longer and overlapping replies, count dropped replies separately, and compare p95 capture-to-final-text delay. [MeetEval cpWER/tcpWER](https://github.com/fgnt/meeteval) permit speaker permutation and can hide consistent name swaps. Score enrolled IDs directly without permutation.

### Gaps

- CAM++ upstream distribution terms were not independently established. There is no local score yet for this team, its microphone, brief interruptions or long absences.
