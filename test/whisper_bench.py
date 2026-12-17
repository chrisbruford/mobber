"""Compare Mobber's release workers on identical clips. Run from the repository root."""
import array
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import statistics
import subprocess
import tempfile
import time
import xml.etree.ElementTree as ET
import zipfile

CACHE = Path('.mobber/benchmark')
MODELS = ('small.en', 'medium.en')
RATE = 16000


def pcm(path):
    return subprocess.check_output(['ffmpeg', '-loglevel', 'error', '-i', str(path),
                                    '-ar', str(RATE), '-ac', '1', '-f', 'f32le', '-'])


def meeting(group, recording, start, stop):
    # AMI Meeting Corpus, manual word timings, CC BY 4.0. See BENCHMARK.md.
    words = []
    with zipfile.ZipFile(CACHE / 'ami.zip') as archive:
        for speaker in 'ABCD':
            xml = ET.fromstring(archive.read(f'words/{recording.split(".")[0]}.{speaker}.words.xml'))
            for w in xml.findall('w'):
                if w.get('punc') != 'true' and w.text:
                    words.append(((float(w.get('starttime')) + float(w.get('endtime'))) / 2, w.text))
    words.sort(key=lambda w: w[0])
    data = pcm(CACHE / recording)
    # Replay the annotated discussion using src/audio.ts's 100 ms frames and quiet rule.
    start, stop, quiet = start * RATE, stop * RATE, 0
    assert len(data) >= 4 * stop and start / RATE <= words[0][0] < words[-1][0] < stop / RATE
    for end in range(start + 1600, stop + 1, 1600):
        frame = array.array('f', data[4 * (end-1600):4 * end])
        quiet = quiet + 1 if sum(x*x for x in frame) < len(frame) * .005**2 else 0
        duration = (end-start) / RATE
        if (duration >= 10 and quiet >= 3) or duration >= 18 or end == stop:
            ref = ' '.join(word for t, word in words if start <= t * RATE < end)
            yield group, start / RATE, ref, data[4 * start:4 * end]
            start, quiet = end, 0


def design():
    statements = [
        "When a webhook arrives twice we should use the idempotency key to deduplicate it before we post anything to the ledger.",
        "I think the API gateway should authenticate the request and then pass the tenant identifier to the downstream service.",
        "If we put the outbox in the same Postgres transaction as the order then a background worker can safely publish the event.",
        "We could keep the access token in memory and rotate the refresh token whenever the client reconnects after an outage.",
        "Should we use Redis for the session cache or can we rely on a read replica with eventual consistency?",
        "The Kafka consumer commits its offset after the database write succeeds. What happens if the process crashes in between?",
        "My concern with Kubernetes is that the readiness probe could fail while the pod is still warming up its connection pool.",
        "The schema migration must be backwards compatible because the old and new versions of the service will run side by side.",
        "Before we merge the pull request on GitHub we need a regression test for the race condition in the retry loop.",
        "The service should retry with exponential backoff and jitter. Once we exhaust the retry budget the message goes to the dead letter queue.",
        "Let's write down why we chose optimistic concurrency for the aggregate and what assumptions would make that decision worth revisiting.",
        "Can we use distributed tracing to correlate the timeout in the front end with the slow query in the billing service?",
    ]
    replies = ["Okay, what about now?", "Nice, I like that.", "Okay.", "Very interesting.",
               "What if the queue is full?", "No, we agreed to keep the original event."]
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / 'voice.aiff'
        for i, text in enumerate(statements + replies):
            for voice in ('Daniel', 'Samantha'):
                subprocess.run(['say', '-v', voice, '-r', '165', '-o', str(path), text], check=True)
                pause = 0 if i < len(statements) else i % 6
                data = bytes(pause * RATE * 4) + pcm(path)
                assert len(data) <= 18 * RATE * 4
                yield ('design' if i < len(statements) else 'reply', f'{voice}-{i}', text,
                       data.ljust(10 * RATE * 4, b'\0'))


def tokens(text):
    return re.findall(r"[a-z0-9]+", text.lower().replace("'", "").replace("’", ""))


def distance(ref, hyp):
    row = list(range(len(hyp) + 1))
    for i, a in enumerate(ref, 1):
        prev, row = row, [i]
        for j, b in enumerate(hyp, 1):
            row.append(min(row[-1] + 1, prev[j] + 1, prev[j-1] + (a != b)))
    return row[-1]


def request(worker, group, data):
    line = group.encode() + b' ' + base64.b64encode(data) + b'\n'
    start = time.monotonic()
    worker.stdin.write(line)
    worker.stdin.flush()
    response = json.loads(worker.stdout.readline())
    elapsed = time.monotonic() - start
    if response.get('error'):
        raise RuntimeError(response['error'])
    text = ' '.join(t['text'].strip() for t in response['turns'])
    return re.sub(r'\[\s*(blank_audio|silence)\s*\]', ' ', text, flags=re.I).strip(), elapsed, response.get('warning')


def run(model, clips, path):
    start = time.monotonic()
    with subprocess.Popen(['speech/.build/release/MobberSpeech'], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, env=dict(os.environ, MOBBER_WHISPER_MODEL=model)) as worker:
        try:
            request(worker, 'warmup', clips[0][3])
            print(model, 'startup + first clip', round(time.monotonic()-start, 3), flush=True)
            with path.open('w') as log:
                for index, (group, key, reference, data) in enumerate(clips):
                    text, seconds, warning = request(worker, group, data)
                    row = dict(model=model, group=group, key=key, sha256=hashlib.sha256(data).hexdigest(),
                               duration=len(data)/(4*RATE), seconds=seconds, warning=warning,
                               reference=reference, text=text, words=len(tokens(reference)),
                               errors=distance(tokens(reference), tokens(text)))
                    print(json.dumps(row), file=log, flush=True)
                    if (index + 1) % 20 == 0:
                        print(model, index + 1, '/', len(clips), flush=True)
        finally:
            worker.stdin.close()
    assert worker.returncode == 0


def summary():
    meetings = []
    for model in MODELS:
        run = [json.loads(line) for name in ('room', 'headset', 'design')
               for line in (CACHE / f'{model}-{name}.jsonl').read_text().splitlines()]
        inputs = [(r['group'], r['key'], r['sha256'], r['reference']) for r in run]
        if not meetings:
            expected = inputs
        assert inputs == expected, 'Models were scored on different clips'
        meetings.append([r for r in run if r['group'] in ('room', 'headset')])
        for group in ('room', 'headset', 'meetings', 'design', 'reply'):
            rows = meetings[-1] if group == 'meetings' else [r for r in run if r['group'] == group]
            times = sorted(r['seconds'] for r in rows)
            n = sum(r['words'] for r in rows)
            errors = sum(r['errors'] for r in rows)
            print(model, group, len(rows), f'{errors}/{n} WER {100*errors/n:.2f}%',
                  f'median {statistics.median(times):.3f}s p95 {times[(95*len(times)-1)//100]:.3f}s',
                  f'max {max(times):.3f}s total {sum(times):.2f}s audio {sum(r["duration"] for r in rows):.1f}s',
                  'warnings', sum(bool(r['warning']) for r in rows),
                  'missed clips', sum(bool(r['words']) and not tokens(r['text']) for r in rows))

    small, medium = meetings
    gaps = [(a, b) for a, b in zip(small, medium) if not tokens(a['text'])]
    errors = sum(r['errors'] for r in small) - sum(a['errors'] - b['errors'] for a, b in gaps)
    n = sum(r['words'] for r in small)
    print('Offline replay using medium for', len(gaps), 'wordless clips,',
          sum(a['errors'] > b['errors'] for a, b in gaps), 'improved,', f'{errors}/{n} WER {100*errors/n:.2f}%')


def compare(name, source, models):
    clips = list(source)
    for model in models:
        run(model, clips, CACHE / f'{model}-{name}.jsonl')


if __name__ == '__main__':
    assert distance(tokens("Let's keep one queue."), tokens("lets keep two queues here")) == 3
    assert distance(['a','b'], []) == 2
    compare('room', meeting('room', 'ES2002a.Array1-01.wav', 50, 1110), MODELS)
    compare('design', design(), MODELS[::-1])
    compare('headset', meeting('headset', 'IS1009a.Mix-Headset.wav', 54, 806), MODELS[::-1])
    summary()
