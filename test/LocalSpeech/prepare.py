"""Prepare immutable model inputs, including fresh room channels and fixed voice trials."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from whisper_bench import CACHE, RATE, design, meeting, pcm

ROOT = CACHE / 'trials'
ROOMS = {'es': ('ES2004a.Array1-01.wav', 0, 1049), 'ts': ('TS3003a.Array1-01.wav', 13, 1477)}
PREVIOUS = {'room': ('ES2002a.Array1-01.wav', 50, 1110), 'headset': ('IS1009a.Mix-Headset.wav', 54, 806)}
PEOPLE = ['Daniel', 'Samantha']


def jargon():
    # Fixed glossary, fresh contexts. The last four sentences are negative controls.
    phrases = [
        'In Mobber we use WhisperKit to capture the words and SpeakerKit to find the speaker.',
        'Could we add OpenTelemetry to the GraphQL API before the next release?',
        'The Terraform plan should create a new Postgres instance and a Redis cache.',
        'What if a webhook arrives before the Kafka consumer starts?',
        'How will we deduplicate requests if the caller omits the idempotency key?',
        'We need a GitHub workflow that checks the Kubernetes resources.',
        'Can distributed tracing show us how long messages sit in the outbox?',
        'Use exponential backoff before moving the order to the dead letter queue.',
        'Could you read this letter and tell me what you think?',
        'Do we want to back off now or leave this open?',
        'The speaker kept talking while we drew the graph on the board.',
        'We should put the box outside and join the queue.',
    ]
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / 'terms.aiff'
        for i, text in enumerate(phrases):
            for voice in PEOPLE:
                subprocess.run(['say', '-r', '175', '-v', voice, '-o', str(file), text], check=True)
                data = pcm(file)
                assert len(data) < 640000
                yield 'jargon', f'{voice}-{i}', text, data.ljust(640000, b'\0')


def scripted():
    # Two introductions, then isolated replies with pauses. No scored phrase trains the labels.
    with tempfile.TemporaryDirectory() as folder:
        file = Path(folder) / 'voice.aiff'
        def speak(voice, text):
            subprocess.run(['say', '-r', '165', '-v', voice, '-o', str(file), text], check=True)
            return pcm(file)
        for voice in PEOPLE:
            text = f'Hello everyone, my name is {voice}. Today we will discuss a change to how our service processes notifications during an outage.'
            data = (bytes(32000) + speak(voice, text))[:640000]
            yield 'named', voice, text, data.ljust(640000, b'\0')
        phrases = ['Okay.', 'Nice, I like that.', 'Very interesting.', 'Yes.', 'What about now?',
                   'No, we need to keep the queue.', 'Right.', 'What if the database goes down?']
        for i in range(32):
            voice = PEOPLE[(i % 2) ^ (i // 8 % 2)]
            text = phrases[i % 8]
            delay = (i % 4 + 1 + i // 16) * RATE * 4
            data = bytes(delay) + speak(voice, text)
            assert len(data) <= 640000
            yield 'named', voice, text, data.ljust(640000, b'\0')

def prepare():
    ROOT.mkdir(parents=True, exist_ok=True)
    rows = []
    with (ROOT / 'index.tmp').open('w') as index:
        def add(clips, prior=None):
            previous = [json.loads(line) for line in (CACHE / f'small.en-{prior}.jsonl').read_text().splitlines()] if prior else None
            for i, (group, key, ref, audio) in enumerate(clips):
                name = f'{group}-{i:03}'
                sha = hashlib.sha256(audio).hexdigest()
                if prior:
                    assert sha == previous[i]['sha256'] and ref == previous[i]['reference'], (prior, i)
                intro = group == 'named' and i < 2
                (ROOT / (name + '.f32')).write_bytes(audio)
                print(group, name, *([key] if intro else []), sep='\t', file=index)
                rows.append(dict(clip=name, group=group, key=key, reference=ref, intro=intro, sha256=sha,
                                 duration=len(audio)/(RATE*4)))
            if prior:
                assert i + 1 == len(previous)
            print(group, i + 1, 'clips', flush=True)
        for group, spec in ROOMS.items():
            add(meeting(group, *spec))
        add(scripted())
        for group, spec in PREVIOUS.items():
            add(meeting(group, *spec), group)
        add(design(), 'design')
        add(jargon())
    assert len({r['clip'] for r in rows}) == len(rows)
    (ROOT / 'index.tmp').replace(ROOT / 'index.tsv')
    (ROOT / 'manifest.json').write_text(json.dumps(rows, indent=1))

if __name__ == '__main__':
    prepare()
