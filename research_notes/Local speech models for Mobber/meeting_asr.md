# Local English recognition for Mobber meetings

## Which recognisers deserve a trial on room audio?

### Takeaway

Test Cohere Transcribe 2 (2B) for accuracy, Transcribe 2 Nano (450M) for fewer omissions at a smaller size, and Parakeet TDT 0.6B v3 as the lightweight alternative. Keep small.en as the control until a candidate wins on identical clips with usable word times.

### Cited Findings

- Mobber's 16 December 2026 benchmark found small.en at 42.58% room WER, 29.98% mixed headset and 37.11% combined. It missed 11 speech clips on the room channel. The two microphones recorded different meetings. Reference words are assigned by midpoint, fillers count, and speaker IDs are excluded. [Mobber benchmark](../../BENCHMARK.md)
- The closest paired check is a small independent Mac test on 7–8 December 2026. It held 15 minutes of AMI ES2004a and 2,305 reference words constant. Table-mic / mixed-headset WER was 20.48% / 14.75% for Nano, 21.78% / 15.01% for Cohere 2B, 22.78% / 14.36% for Parakeet v3, 24.60% / 15.31% for Qwen3-ASR 1.7B and 36.05% / 19.05% for whisper.cpp large-v3-turbo Q5 with Silero. Room deletions were 366, 443, 414, 477, 751 respectively. Cohere 2B substituted only 53 words against Nano's 95. [Kingy AI test, results and protocol](https://kingy.ai/blog/cohere-transcribe-2/)
- That test used an M4 Pro, a Whisper normalizer that removes fillers, variable quiet cuts for Cohere, 20–30 second quiet cuts for Qwen and Parakeet and a separate voice filter on Whisper. It did not score timing, test turbo without filtering on room audio, or include WhisperKit small.en. The turbo result is specific to that pipeline. [Kingy AI](https://kingy.ai/blog/cohere-transcribe-2/)
- Stronger evidence for the larger Cohere model comes from the [11 December 2026 technical report](https://arxiv.org/abs/2612.19230). Cohere's own CHiME-6 far-field conversation runs gave 13.26% for 2B, 14.92% Nano, 14.57% Qwen 1.7B, 15.27% Parakeet Ultra, 16.37% Parakeet v3 and 20.29% Whisper large-v3. Other research models in the table did better still. [Table 1](https://arxiv.org/pdf/2612.19230#page=9) differs slightly from the [release blog](https://cohere.com/blog/transcribe-2) on Qwen, which lists 14.67%. Use the report consistently.
- The independent hidden FFASR test supports Cohere 2B. Low signal-to-noise far-field WER was 16.34% 2B, 27.64% Nano, 29.26% Qwen 1.7B, 38.48% Parakeet v3 and 40.49% Whisper large-v3. The overall average includes close-talk audio and actually slightly favours Whisper over Parakeet v3, 18.02% to 18.26%. Competitor snapshot 30 November. [Table 17](https://arxiv.org/pdf/2612.19230#page=32) and [FFASR](https://huggingface.co/spaces/treble-technologies/ffasr)
- On short-form AMI / Earnings-22, Cohere reports 6.52% / 4.27% for 2B, 7.70% / 5.05% for Nano, 8.31% / 5.84% for Qwen 1.7B, 8.42% / 5.77% for Ultra, 9.01% / 5.81% for v3 and 13.63% / 7.99% for Whisper large-v3. This combines Cohere's runs with Open ASR v1.18.0, 4 December 2026. The AMI clips have individual speaker and headset IDs. Both the common normalization and segmented inputs differ from Mobber. [Tables 19–20](https://arxiv.org/pdf/2612.19230#page=33), [normalization](https://arxiv.org/pdf/2612.19230#page=29) and [HF dataset examples](https://huggingface.co/datasets/hf-audio/open-asr-leaderboard)
- The earlier NVIDIA greedy eight-set protocol gives AMI / Earnings-22 WER of 11.16% / 11.15% for English [TDT v2](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2) and 11.31% / 11.42% for multilingual [TDT v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3). Both list AMI among training corpora. This establishes domain familiarity but cannot establish overlap of specific test recordings. Keep those figures separate from the December leaderboard.
- The Swift [AnySpeechRecognizer project](https://github.com/mattt/AnySpeechRecognizer) measured four AMI headset-mix meetings (90 minutes, M4 Max), with lowercase and punctuation normalization. File WER was 24.49% Qwen 1.7B, 25.17% Ultra, 26.72% v3 and 29.24% Apple. Its live mode gave 23.56% Ultra and 23.95% v3, with occasional missing windows under overlap. [LokalBot](https://www.lokalbot.com/blog/local-stt-vs-cloud-apis) saw 17.6% Qwen vs 19.2% v3 on 16 shorter 90–120 second mixed-headset windows with overlapping confidence intervals. It also found segmenting at speaker turns increased its AMI WER from 17.7% to 26.5%.

### Inferences

- If one new model can be tried, choose Cohere 2B provided the Swift build supplies word times. If that integration is incomplete, start with timed Parakeet. Test Nano alongside 2B for dropped speech. Try English v2 if already supported, since the cards show little difference from v3. Qwen 1.7B is a useful accuracy challenger when a second alignment stage is acceptable. Use Whisper large-v3 or turbo as a low-cost comparison where the installed runtime already supports them.
- Individual headset (IHM), mixed headsets and one distant microphone (SDM) answer different questions. Compare headsets and SDM from the same AMI meeting before attributing any improvement to capture. Score chronological WER separately from speaker-assigned metrics such as cpWER or diarization error rate.

### Gaps

- No paired Swift comparison against Mobber's small.en on the same room clips was established. No result here quantifies a gain on this team's room or fast technical speakers. One paired meeting cannot reliably rank small differences. Exact ES2004a array channel, short-form benchmark microphone configuration for every clip and a room-mic comparison of v2 vs v3 remain unverified.

## What matters for pauses, technical terms and word times?

### Takeaway

Use verbatim mode and check the actual timing output. Keep a held-out set of team terms and short replies after silence. Aggregate WER can mask losing a code, a negation or a whole quiet turn.

### Cited Findings

- With fillers, repetitions and false starts retained, English Nyra verbatim WER / disfluency F1 was 3.64% / 84.65 for Cohere 2B, 4.21% / 84.42 for Nano, 4.00% / 85.47 for Parakeet v3, 5.83% / 52.56 for Qwen 1.7B and 10.70% / 9.89 for Whisper large-v3. These are vendor runs on a distinct benchmark. [Table 11](https://arxiv.org/pdf/2612.19230#page=27)
- Across 659 non-speech HushBench clips, Cohere reported any output with auto language on 0% for 2B, 0.61% for Nano and 0% for Qwen 1.7B. Explicit English changed Qwen to 96.97% in that setup. This measures non-speech insertions, separate from lost quiet words. [Table 18](https://arxiv.org/pdf/2612.19230#page=32)
- Voice Code Bench uses 300 workplace clips and 1,482 critical entities including flags and paths. A model judge checks whether each value is recoverable. [HF methodology, 2 December](https://huggingface.co/blog/voice-code-bench) gives 87.31% Whisper large-v3 and 78.81% Parakeet v3 despite similar WER. [Table 20, 4 December snapshot](https://arxiv.org/pdf/2612.19230#page=33) gives 87.79% Cohere 2B, 86.64% Nano and Qwen 1.7B, 87.31% Whisper large-v3, 84.41% Ultra and 77.67% v3 with fast-gpu-asr. Avoid combining the two v3 entries.
- [Cohere Transcribe 2 Nano and 2B](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano) support verbatim output and word alignment from the same encoder pass, with a 10 ms boundary head in Transformers. They have no free-form vocabulary prompts or native streaming. Auto language on clips under three seconds cost 0.90 points for 2B and 2.29 points for Nano on Common Voice. The card lists FluidAudio and warns that backend support varies.
- On FA-Bench, mean F1 for matching word boundaries within 20 ms on TIMIT and Buckeye clean/noisy was 68.3 for Cohere 2B, 68.5 for Nano, 38.8 for Qwen plus aligner, 16.4 for Parakeet v3 and 4.9 for Whisper large-v3. Cohere's coarser CTC-only path scored 38.9 and 39.2. Precision of the output grid alone does not describe error. [Definition](https://arxiv.org/pdf/2612.19230#page=11) and [timing results](https://arxiv.org/pdf/2612.19230#page=22)
- [Qwen's reference implementation](https://github.com/QwenLM/Qwen3-ASR) uses a separate Qwen3-ForcedAligner-0.6B for timestamps. Its streaming interface omits timings. [NVIDIA v2](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2) and [v3](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3) support word times and use [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), permitting commercial sharing with attribution, licence link and indication of changes. [Cohere's two releases](https://cohere.com/blog/transcribe-2) and [Qwen3-ASR 1.7B](https://huggingface.co/Qwen/Qwen3-ASR-1.7B) list [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0). [OpenAI Whisper](https://github.com/openai/whisper) lists MIT for code and weights, 244M for small, 809M for turbo and 1,550M for large. Check the chosen converted weights separately.

### Inferences

- Freeze Mobber's exact clip hashes and scorer for the first comparison. Log insertions, substitutions, deletions, empty speech windows, output on silent windows, term recall and false term insertions, along with the current end-to-end worker p95. Add timestamp errors on matched words near speaker turns and test the first reply after five seconds of silence. Trial any glossary or clip-boundary change separately. Compare only on held-out recordings after picking settings.

### Gaps

- No controlled single-room result establishes technical vocabulary prompting gains, fast speech performance or local Swift timing quality. No audio was uploaded, downloaded or decoded during this review.
