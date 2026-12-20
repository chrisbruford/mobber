# Whisper comparison for Mobber

To compare transcript correction models on reviewed meeting exports, see the [private correction benchmark](docs/correction-benchmark.md).

See the [follow-up experiments](reports/Local%20speech%20experiments.md) for speaker tracking, Cohere Transcribe 2, Parakeet Ultra and glossary results.

**Keep `small.en` as the live default.** In the 16 December 2026 run it made 122 fewer word errors across two meetings. The median clip took 0.495 seconds to process with small and 1.207 seconds with medium. Both kept up with real time. Medium did better on scripted engineering statements and missed fewer whole clips.

## Results

Each model received the same 183 clips, totalling 36 minutes 12 seconds. The rows below show word error rate and median processing time per clip. Lower is better for both measures.

| Audio | Clips | Reference words | Small WER | Medium WER | Small median | Medium median |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Meeting, room microphone | 105 | 2,633 | 42.58% | 44.89% | 0.465 s | 1.083 s |
| Meeting, headset mix | 42 | 2,018 | 29.98% | 33.00% | 0.710 s | 1.727 s |
| **Both meetings** | **147** | **4,651** | **37.11%** | **39.73%** | **0.495 s** | **1.207 s** |
| Synthetic engineering statements | 24 | 494 | 3.24% | 2.02% | 0.527 s | 1.398 s |
| Synthetic short replies | 12 | 50 | 0% | 0% | 0.450 s | 0.742 s |

Across the 30 minutes 12 seconds of meetings, small made 1,726 word errors and medium made 1,848. The 95th percentile processing time was 0.819 s for small and 2.054 s for medium. The slowest clips took 1.145 s and 4.828 s respectively. Startup including the first warm-up clip ranged from 0.95 to 1.46 s for small and 1.56 to 2.44 s for medium over three starts each.

On the engineering statements, medium made 10 word errors against small's 16. For example, medium correctly transcribed “outbox” where small wrote “art box”. Both wrote “Q” for “queue” in “dead letter queue”. The meeting results are a better guide to live group discussion. Neither recording captures this team's voices or room.

### Missing speech

On the room microphone, small returned no words for 11 clips with speech and medium did so for three. Medium produced words for all 11 clips missed by small, reducing errors on nine and tying on two. Neither model missed a whole speech clip on the headset mix.

**Next experiment** — try medium only when small returns no words. Applying that rule to the saved outputs selected 15 clips, including four with no reference words. It reduced the combined meeting errors by 104 to 1,622, or **34.87% WER**. We chose this rule after seeing the results. It needs validation on a fresh recording, including the cost of loading or keeping a second model in memory. Mobber has no automatic retry enabled.

### Short replies and speaker names

Both models transcribed all 12 synthetic short replies correctly. SpeakerKit handles voice matching separately. The word scores cannot establish whether either model reduces incorrect speaker labels.

The separate `pnpm test:speech` suite passed with small. With medium, the timestamp assertion failed twice for “Nice, I like that.” after five seconds of silence. Both identified Samantha correctly. Small placed the start at 4.96 s and medium at 4.04 s, earlier than the test's 4.5 s lower bound. The single-speaker path uses Whisper's segment start for that timestamp. The check remains unchanged.

## How we measured

The test ran on an Apple M5 Pro with 48 GB of unified memory and macOS 27.2.1. Both models used the same release build, the pinned WhisperKit and SpeakerKit versions in `speech/Package.resolved`, word timestamps and one temperature fallback. The benchmark ran the workers one at a time and verified matching audio hashes and reference text for every pair.

- **Room microphone** — [AMI ES2002a, Array1-01](https://groups.inf.ed.ac.uk/ami/AMICorpusMirror/amicorpus/ES2002a/audio/), seconds 50–1110. Four people in a product design meeting. Small ran first.
- **Headset mix** — [AMI IS1009a, Mix-Headset](https://huggingface.co/datasets/FluidInference/ami-corpus-mirror), seconds 54–806. A different meeting with four participants. Medium ran first. The speakers and content differ, so these recordings cannot isolate the effect of microphone choice.
- **Engineering statements and replies** — twelve software design statements and six short replies, each spoken by the macOS Daniel and Samantha voices at 165 words per minute. Each clip runs ten seconds, including pauses. Medium ran first. These are controlled examples with limited vocabulary and no cross-talk.

For the meetings, the script recreates Mobber's 100 ms frames, quiet detection and 10–18 second clip batching, including the last partial clip. Each reference word belongs to the clip containing its midpoint. We combine speakers in chronological order and strip whitespace-only and silence markers from the output.

**Word error rate** is the sum of insertions, deletions and substitutions across clips divided by the number of reference words. Scoring ignores case, apostrophes and punctuation. It keeps fillers, repeated words and interruptions. Word boundaries count, so “back off” differs from “backoff”. Overlapping voices and words split across clip boundaries can increase the score. Speaker identities are excluded from this metric.

**Latency** runs from submitting the prepared audio to receiving the worker's full JSON response, including Whisper transcription and SpeakerKit processing. Recording time, browser rendering, HTTP and model downloads are excluded. Each worker first processed one unscored warm-up clip. Each scored clip ran once per model. The 95th percentile uses the nearest rank.

The [AMI Meeting Corpus](https://groups.inf.ed.ac.uk/ami/download/) recordings and manual annotations v1.6.2 are from the AMI Consortium, distributed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). See Jean Carletta et al., *The AMI Meeting Corpus: A Pre-announcement*, MLMI 2005. The benchmark trims and segments the audio and normalises the annotations for scoring.

## Reproduce

Use the Mac prerequisites in [README.md](README.md), Python 3.9+, ffmpeg and the Daniel and Samantha system voices. Both Whisper models can stay installed. Run these steps from the repository root. The downloads and per-clip results stay under the local model cache and the ignored `.mobber/benchmark/` directory.

```sh
pnpm speech
MOBBER_WHISPER_MODEL=medium.en pnpm speech
mkdir -p .mobber/benchmark
curl -fL --retry 4 --retry-delay 20 https://groups.inf.ed.ac.uk/ami/AMICorpusAnnotations/ami_public_manual_1.6.2.zip -o .mobber/benchmark/ami.zip
curl -fL --retry 4 --retry-delay 20 https://groups.inf.ed.ac.uk/ami/AMICorpusMirror/amicorpus/ES2002a/audio/ES2002a.Array1-01.wav -o .mobber/benchmark/ES2002a.Array1-01.wav
curl -fL --retry 4 --retry-delay 20 https://huggingface.co/datasets/FluidInference/ami-corpus-mirror/resolve/main/sdm/IS1009a.Mix-Headset.wav -o .mobber/benchmark/IS1009a.Mix-Headset.wav
python3 test/whisper_bench.py
```

If the models and input files are already present, rerun just the Python command. Each run replaces the local JSONL logs. They contain the reference, transcript, duration, audio hash, error count and processing time for each clip.
