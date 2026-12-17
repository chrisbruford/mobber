# Keep each speaker’s short replies together

**Test NVIDIA Nemotron 3 Diarization first** to see if it stops one person acquiring several identities. It carries speaker history across audio chunks, which could help it recognise someone returning with a brief “yes” ([NVIDIA](https://huggingface.co/nvidia/Nemotron-3-Diarization)). For more accurate words from a shared room microphone, my first pick is **Cohere Transcribe 2 (2B)**, with Nano alongside it to check for missed speech. Keep WhisperKit `small.en` live for now. As of 16 December 2026, these alternatives remain untested on this team’s voices in Mobber.

## A correct transcript can still give the wrong person credit

Both Whisper models got all 12 synthetic short replies right. Mobber’s word error rate (WER) ignores speaker identity, so it would also give full marks if someone else got credit for every reply ([benchmark](../BENCHMARK.md)). That matters when a checkpoint attributes a decision or commitment.

Mobber already uses SpeakerKit’s version of pyannote Community-1. It keeps voice references across clips, but groups speakers afresh on each 10–18 second batch. The worker repeats the audio to reach 30 seconds. With several speakers it assigns words by their midpoints. A split can originate in that grouping, the match to a known voice or the timing of a speaker change ([SpeakerKit](https://github.com/argmaxinc/argmax-oss-swift/blob/e9c583783b1e1d4e01b283b426401392f0bac47e/README.md#speakerkit), [worker](../speech/Sources/MobberSpeech/main.swift), [voice matching](../speech/Sources/MobberSpeech/Voices.swift)).

**An introduction supplies a voice reference.** Naming a numbered voice changes the label everywhere that identity appears. Reassigning an entry corrects that entry. Neither edit teaches the matcher how to recognise the next reply ([Mobber’s correction rules](../README.md#L30-L46)).

## Test continuous tracking before changing voice matching

Try [FluidAudio’s FP16 `fast32` conversion](https://huggingface.co/FluidInference/nemotron-3-diarization-coreml) on one continuous stream per recording. NVIDIA reports **12.80% diarisation error** against 21.73% for its older Sortformer on 16 distant-microphone AMI meetings, including overlap. This covers missed speech, false alarms and speaker confusion. Nemotron got the speaker count right in 14/16 meetings against Sortformer’s 15/16 ([NVIDIA results](https://huggingface.co/nvidia/Nemotron-3-Diarization#ami-test-sdm)). The comparison excludes SpeakerKit, and the conversion’s Mac scores use headset mixes.

Nemotron tracks up to eight anonymous voices. Match clear solo speech to introductions, carry confirmed names through brief replies and leave conflicting evidence unassigned. Overlap detection alone cannot recover two simultaneous sentences from one transcript. If the tracks stay stable but names still drift, compare [CAM++ v2](https://huggingface.co/FluidInference/campplus-coreml) for voice matching. Its published test used isolated 3–8 second headset samples, leaving one-word replies an open question.

## Cohere 2B leads on noisy speech, while Nano missed fewer words in one meeting

On one **M5 Pro with 48 GB**, `small.en` scored 42.58% room WER against 44.89% for `medium.en`. Small missed 11 whole speech clips against three for medium. Across both meetings, retrying empty outputs with medium would have reduced WER from 37.11% to 34.87%. This retrospective rule needs fresh validation. The headset recording came from a different meeting, so the gap cannot isolate microphone quality ([local results](../BENCHMARK.md)).

| Local candidate | Why try it | Main trade-off |
| --- | --- | --- |
| **Cohere Transcribe 2, 2B** | Best noisy-room prospect. On low signal-to-noise far-field audio it scored 16.34% WER against Nano’s 27.64% ([FFASR results](https://arxiv.org/pdf/2612.19230#page=32)). | About [4.07 GB of Core ML components](https://huggingface.co/FluidInference/cohere-transcribe-2.0-coreml). |
| **Cohere Nano, 450M** | In one 15-minute AMI table-mic test Nano deleted 366 words against 443 for 2B ([Mac comparison](https://kingy.ai/blog/cohere-transcribe-2/)). | More substitutions, 95 against 53, but only [556 MB of components](https://huggingface.co/FluidInference/cohere-transcribe-2.0-nano-coreml). |
| **Parakeet Ultra** | Test a fixed glossary of service names and engineering terms using [custom vocabulary](https://github.com/FluidInference/FluidAudio/releases/tag/v0.18.7). | Check false insertions and joins where clips exceed its [15-second window](https://github.com/FluidInference/FluidAudio/blob/main/Documentation/ASR/LongTranscription.md). |
| **WhisperKit Large v3 Turbo** | Least integration work. Reuse the existing runtime with [`large-v3-v20240930_turbo`](https://github.com/argmaxinc/argmax-oss-swift#available-models). | The [worker](../speech/Sources/MobberSpeech/main.swift) currently accepts only small and medium. |

Published percentages cannot predict a Mobber gain. [FluidAudio 0.18.7](https://github.com/FluidInference/FluidAudio/releases/tag/v0.18.7) supports local Swift word timings for both Cohere models. Its [M5 Pro command-line test](https://github.com/FluidInference/FluidAudio/blob/main/Documentation/ASR/Cohere.md) processed 147 seconds in 1.7–2.3 seconds with Nano and 6.6 seconds with 2B, excluding SpeakerKit and with unclear timing settings. Faster processing leaves Mobber’s [10–18 seconds of capture](../src/audio.ts#L61-L110) unchanged.

## One short room session can separate the failures

Use fresh room audio for Nemotron because Mobber’s ES2002a belongs to the [AMI training split](https://github.com/pyannote/AMI-diarization-setup/blob/main/lists/train.meetings.txt) used by [NVIDIA](https://huggingface.co/nvidia/Nemotron-3-Diarization). With consent, reserve 15 minutes of design discussion with introductions, an unintroduced guest, interruptions and replies after long pauses. Exclude introductions from scoring. Mark words, times and true speakers.

Hold transcription fixed while comparing trackers. **Fix each introduced person’s ID at enrolment.** If Alice and Bob swap names throughout, every swapped reply counts as wrong. Map anonymous tracks once per meeting. Count split identities, wrong names, unknowns, dropped replies and manual corrections separately, especially for replies under one second. Check whether the guest ever receives a participant’s name.

Then hold speaker processing fixed. Replay the same benchmark clips and the fresh session in English verbatim mode where available. Check WER, missing turns, technical terms, timestamps after five seconds of silence and full worker latency against small’s **0.819-second meeting p95** ([benchmark](../BENCHMARK.md)).

## Conclusion

Adopt a speaker change only if it saves corrections without increasing false names. For checkpoints, check whether the transcript preserves who agreed to do what, including negations. A single lost “don’t” can reverse a decision while barely moving the overall score.
