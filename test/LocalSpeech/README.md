# Repeat the local speech experiments

Run from Mobber’s root on Apple silicon. The comparison uses the existing Whisper small.en and SpeakerKit models, Swift 6, Python 3.9+, ffmpeg, and macOS voices Daniel and Samantha. See [the baseline](../../BENCHMARK.md) for setup, annotation and recording URLs. Keep the original three small.en JSONL files for the hash checks. A clean checkout must first run the baseline or copy the original inputs and logs. There is no need to stop Mobber. Avoid recording or heavy use of the Mac when comparing timings.

The four [FluidAudio 0.18.7](https://github.com/FluidInference/FluidAudio/releases/tag/v0.18.7) weight sets use about 5.5 GB. [fetch.py](../../speech/fetch.py) pins the Hugging Face revisions, verifies every model file and keeps them under `.mobber/models/`. The build adds a separate Swift package in this test folder. [build.sh](build.sh) reuses the app’s Swift voice matcher and audio preparation. Rebuild after changes to the worker. The benchmark never opens a microphone or contacts Claude.

```sh
for id in ES2004a TS3003a; do
  curl -fL --retry 4 --retry-delay 5 "https://groups.inf.ed.ac.uk/ami/AMICorpusMirror/amicorpus/$id/audio/$id.Array1-01.wav" -o ".mobber/benchmark/$id.Array1-01.wav"
done
python3 speech/fetch.py --all
sh test/LocalSpeech/build.sh
python3 -B test/LocalSpeech/prepare.py
sh test/LocalSpeech/run.sh nemotron small nano cohere ultra glossary
sh test/LocalSpeech/confirm.sh
python3 -B test/LocalSpeech/transcripts.py
python3 -B test/LocalSpeech/speakers.py small cohere
python3 -B test/LocalSpeech/replay.py
```

With the cache intact, `transcripts.py` and `speakers.py` rescore the original experiments. Replaying a model replaces that model’s results for the selected groups. Use a complete run when changing audio to avoid stale results. The timed tests run sequentially. Each process warms up on the first engineering clip, which is scored again normally in the main comparison. The follow-up runs all five configurations on the additional jargon clips. It also runs the full Cohere model on both new room channels and the scripted introductions.

After `pnpm speech`, `replay.py` sends the scripted introductions, short replies and two room recordings through the installed app worker. It scores the speaker IDs in the actual transcript turns and includes worker communication time. It reads the fixture manifest and audio without replacing any benchmark results.

The ignored `.mobber/benchmark/trials/` directory contains the input manifest, 16 kHz mono float samples, streams of eight float32 channel probabilities per 10 ms frame, per-clip result JSON including raw word timings and speaker spans, and logs. Its `scores.json` contains per-clip metrics. The model names `nano`, `cohere`, `ultra` and `glossary` denote Transcribe 2 Nano, Transcribe 2 2B, Parakeet Ultra and the same Ultra weights with the [20-term glossary](terms.txt) at default boost.

Public meetings and annotation v1.6.2 come from the [AMI Meeting Corpus](https://groups.inf.ed.ac.uk/ami/download/), AMI Consortium, Jean Carletta et al., MLMI 2005, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The replay trims, segments and converts the recordings and normalises the words. The two new room meetings appear in the [AMI test split](https://github.com/pyannote/AMI-diarization-setup/blob/main/lists/test.meetings.txt). This does not establish that every model’s training corpus excluded them.
