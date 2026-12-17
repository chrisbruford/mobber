# Local speech experiments for Mobber

16 December 2026 · Apple M5 Pro, 48 GB · [Repeat the experiments](../test/LocalSpeech/README.md) · [Prior benchmark](../BENCHMARK.md) · [Research](Local%20speech%20models%20for%20Mobber.md)

**Mobber now pilots Cohere Transcribe 2 2B with Nemotron 3 fast32.** On two room-microphone recordings the combination recovered 1,456 more words with the right speaker track than Whisper small.en and the original matcher. The trade-off is around half a second more transcription and speaker processing per clip for the full Cohere model in the original benchmark.

## Check against the integrated worker

After integration we sent the same clips through the [app worker](../speech/Sources/MobberSpeech/main.swift) and scored the returned transcript turns with [replay.py](../test/LocalSpeech/replay.py). The first implementation finished each clip separately while keeping the speaker cache. The selected implementation scores the last words immediately on pause and keeps up to 2.88 seconds of unfinished sound features in memory. The next clip gives Nemotron enough context to update its speaker history. Previously displayed turns and corrections stay intact.

| Room recording | Reference words | Correctly transcribed | Correct word and track, separate clip endings | Correct word and track, shared context |
| --- | ---: | ---: | ---: | ---: |
| ES2004a | 2,653 | 1,931 | 1,610 | 1,789 |
| TS3003a | 2,534 | 1,817 | 1,786 | 1,755 |
| Combined | 5,187 | 3,748 | 3,396 (65.5%) | **3,544 (68.3%)** |

Shared context gained 179 words on one meeting and lost 31 on the other. Both versions returned four tracks per meeting on the matched words. This check reuses the recordings that informed the decision. The overall result happens to equal the continuous offline experiment below. The individual meetings scored differently. We matched anonymous tracks to real participants once per meeting after the replay, so the result measures consistency with an optimistic mapping.

The integrated worker also attributed all 32 scripted replies to the right introduced macOS voice. In a browser test, two separate captures of “Okay” and “Very interesting” appeared as one paragraph under the introduced name. A live group with introductions in the intended room remains the most useful next test.

## What a checkpoint could use

We replayed the two fresh meetings with 2B after it led on the original meetings. This follow-up asks how much of the human transcript survived with the right speaker. Each row uses the same **5,187 reference words**. Omissions, substitutions and unassigned words earn no credit. Insertions are penalised in WER separately. The speaker mapping is a best fit calculated after the meeting, so the results are optimistic for live naming.

| Transcription | Tracking | Correct words with usable times | Of those, correctly attributed | Correct word and speaker / all reference words |
| --- | --- | ---: | ---: | ---: |
| Whisper small.en | Mobber | 2,392 | 2,088 (87.3%) | 40.3% |
| Whisper small.en | Nemotron | 2,392 | 2,307 (96.4%) | 44.5% |
| Cohere 2B | Mobber | 3,748 | 2,977 (79.4%) | 57.4% |
| **Cohere 2B** | **Nemotron** | **3,748** | **3,544 (94.6%)** | **68.3%** |

2B lowered WER from 55.74% to 29.03% and dropped 29 speech clips against Whisper’s 48 on these harder recordings. We saw a practical downside to changing transcription alone. With 2B returning more words, Mobber produced 29 and 35 IDs on the scored words. Nemotron kept four per meeting. On 70 matched words from short speech runs, the scores were 18 correct with Mobber and 50 with Nemotron. We used the same saved Nemotron tracks with both transcription outputs. The combined analysis is an offline replay, with no measurement of live delivery latency for the pair.

## Transcription on the original meetings

Each model heard the same 147 clips, with 4,651 reference words over 30 minutes 12 seconds. The room and headset recordings are different meetings. Word error rate (WER) counts substitutions, omissions and insertions against the reference word count. Lower is better. A missed clip has reference words and no recognised words.

| Local model | Room WER | Headset mix WER | Combined WER | Errors | Missed clips | Median | 95th percentile |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Whisper small.en | 43.41% | 29.53% | 37.39% | 1,739 | 8 | 0.492 s | 0.754 s |
| Cohere Transcribe 2 Nano | 24.57% | **21.21%** | 23.11% | 1,075 | 3 | 0.328 s | **0.422 s** |
| Cohere Transcribe 2 2B | **23.17%** | 22.00% | **22.66%** | **1,054** | 5 | 1.015 s | 1.700 s |
| Parakeet Ultra | 26.78% | 22.84% | 25.07% | 1,166 | **0** | **0.253 s** | 0.739 s |
| Parakeet Ultra with glossary | 27.23% | 23.49% | 25.61% | 1,191 | **0** | 0.256 s | 0.767 s |

**2B avoided 685 word errors versus Whisper** on this replay. It saved just 21 versus Nano, with 37 fewer errors in the room and 16 more on the headset mix. Nano missed fewer clips. The strongest evidence for 2B comes from combining room accuracy with the engineering and timing results.

We resampled matched clip pairs 5,000 times, drawing with replacement within each recording. The middle 95% of word error reductions for 2B ranged from 11.85 to 17.70 percentage points against Whisper and −0.75 to 1.52 against Nano. The latter range includes a Nano win. This checks sensitivity to clip choice within two recordings. It cannot predict results in a new room.

These timings cover the warm transcription and word alignment pass plus Mobber’s SpeakerKit analysis and voice matching when text was returned. They exclude capture, IPC, file reads, model loading, UI and the separate Nemotron pass. The current 10–18 second recording window still dominates waiting time. We ran one timed pass per model, sequentially. Each used the same hashed inputs. The original [Whisper-only comparison](../BENCHMARK.md) measured 37.11% with the app’s JSON transport and final turn assembly. This run scored raw transcript text using the same normalisation. We kept the rerun as the control.

## Short replies and technical terminology

All five configurations got the words right on the 12 original short replies. The time assigned to those words sometimes fell in silence. We compared the first word start to the first sample with absolute amplitude above 0.01 in the clean fixture. That is an onset estimate, with no manual phonetic annotation.

| Model | Engineering errors / 494 words | Exact terms / 28 | Starts off by over 0.5 s / 12 | Worst deviation |
| --- | ---: | ---: | ---: | ---: |
| Whisper small.en | 16 | 22 | 1 | 1.108 s |
| Cohere Nano | 6 | 23 | 2 | 3.232 s |
| Cohere 2B | **2** | **27** | **0** | **0.028 s** |
| Parakeet Ultra | 10 | 23 | 2 | 0.567 s |
| Parakeet Ultra with glossary | 11 | 22 | 2 | 0.567 s |

Both voices said “Very interesting” beginning at about 3.0 seconds and ending near 4.1. Nano placed the starts at 5.84 and 6.24 seconds. A speaker tracker that uses those word times could credit the next person.

### Parakeet’s glossary helped with project names

We froze a [20-term glossary](../test/LocalSpeech/terms.txt) before running either Parakeet configuration. We used the default decode-time boost. Alongside the original 24 clips we generated 24 new examples with different wording, including eight controls such as “Could you read this letter” where substituting “Redis” would be wrong. Each term counted at most as often as it appeared in the reference for that clip. The scorer ignores case and punctuation but retains word boundaries. “Whisper kit” therefore misses “WhisperKit”.

| Model | New examples, exact terms / 38 | Both sets, exact terms / 66 | Both sets, word errors / 774 |
| --- | ---: | ---: | ---: |
| Whisper small.en | 25 | 47 | 40 |
| Cohere Nano | 26 | 49 | 26 |
| Cohere 2B | **30** | **57** | **17** |
| Parakeet Ultra | 23 | 46 | 35 |
| Parakeet Ultra with glossary | 27 | 49 | 32 |

Parakeet with the glossary lost one exact match on the original examples and gained four on the new ones, rising from **46 to 49 of 66** overall. It recovered “Mobber” and “WhisperKit” in one example, but split “OpenTelemetry” in two others. Neither configuration falsely inserted an exact glossary term on the negative controls. The glossary also added **25 word errors** across the two ordinary meetings, which contained no exact glossary terms. I would leave broad vocabulary boosting off by default.

## Speaker tracking

**Nemotron kept the four speakers in each room meeting on four tracks.** With Whisper small fixed, the current Mobber matcher produced 15 and 21 IDs on the same scored words. A track here means a distinct speaker ID used for at least one scored word. An ID can also be shared in error.

| Four-person room meeting | Words scored | Current IDs | Nemotron tracks | Correct with current matcher | Correct with Nemotron |
| --- | ---: | ---: | ---: | ---: | ---: |
| ES2004a | 1,260 | 15 | 4 | 1,100 (87.3%) | 1,204 (95.6%) |
| TS3003a | 1,132 | 21 | 4 | 988 (87.3%) | 1,103 (97.4%) |
| Combined | 2,392 | — | — | 2,088 (87.3%) | 2,307 (96.4%) |

Of those words, the current matcher assigned 302 to the wrong identity and left two unknown. Nemotron assigned 69 to the wrong identity and left 16 unknown. For speech runs of one second or less the scores were **13/36 versus 23/36**. Only 36 of 370 reference words in those short runs qualified. A tracker cannot recover missing speech.

**Named replies** used two local macOS voices, Daniel and Samantha. Each gave a ten-second introduction before 32 scripted replies, including “Okay”, “Yes” and “Right” after one to five seconds of silence. Mobber used its normal introduction matcher. For Nemotron we associated the dominant track in each introduction with its name, then froze that mapping. The current matcher got 20 replies completely right and left 12 unknown. Nemotron got all 32 right. Neither used an incorrect name. These are 8 phrases repeated across two voices and two pause schedules. The test cannot establish accuracy for real guests, cross-talk or a restart after pausing.

### How we scored identity

We used 41 minutes 53 seconds of fresh [AMI](https://groups.inf.ed.ac.uk/ami/download/) test-split room audio, ES2004a Array1-01 from 0–1049 seconds and TS3003a Array1-01 from 13–1477 seconds. The two methods shared one Whisper decode. We aligned the words to the human transcript by minimum edit distance per clip and kept only exact matches with a usable in-clip start time, **2,392 of 5,187 reference words**. The first ES2004a clip triggered a Whisper pixel-buffer failure, also reproduced in the original worker. It counts as a missing transcript in word scoring. We grouped each reference speaker’s words into runs with gaps of at most half a second.

Mobber used [its existing voice matching](../speech/Sources/MobberSpeech/Voices.swift) and nearest speech segment at the word midpoint. [Nemotron 3](https://huggingface.co/FluidInference/nemotron-3-diarization-coreml) FP16 fast32 kept one stream per meeting, including pauses. We selected the channel with the largest summed activity across each word and abstained when no channel reached 0.5 in any frame. We clipped spans at the clip end. For each meeting and method we matched IDs to the four anonymous participants once, maximising agreement with a one-to-one assignment. Extra IDs count as errors. This measures consistency given a best-case label mapping. The real participants never supplied introductions. The metric does not measure time-based diarisation error or real name recognition.

The tracker processed the two recordings in 5.92 and 5.61 seconds respectively, excluding file reads, setup, transcription and name matching. The [fast32 preset](https://github.com/FluidInference/FluidAudio/blob/v0.18.7/Documentation/Diarization/Nemotron3.md) buffers 2.88 seconds of input. A live implementation needs to keep the stream running across clip boundaries and handle pause, resume and manual corrections explicitly.
