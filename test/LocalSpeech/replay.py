"""Score the actual worker's returned turns, including session tracking and introductions."""
import base64
import hashlib
import json
import statistics
import subprocess
import time
import uuid

from speakers import ROOT, ROOMS, aligned, mapping, reference, spoken, tokens


def replay(worker, group, rows):
    names = {}
    gold = reference(group) if group in ROOMS else []
    pairs, times = [], []
    correct = 0
    for row in rows:
        audio = (ROOT / (row['clip'] + '.f32')).read_bytes()
        assert hashlib.sha256(audio).hexdigest() == row['sha256']
        fields = [group]
        if row['intro']:
            names[row['key']] = str(uuid.uuid4())
            fields.append(names[row['key']])
        start = time.monotonic()
        worker.stdin.write(' '.join(fields).encode() + b' ' + base64.b64encode(audio) + b'\n')
        worker.stdin.flush()
        result = json.loads(worker.stdout.readline())
        assert not result.get('error'), (row['clip'], result)
        if row['intro']:
            assert result['introduced'] == names[row['key']] and not result['turns']
            continue
        if result['turns']:
            assert result.get('engine') == 'Cohere 2B + Nemotron', (row['clip'], result)
        if names:
            ids = {t.get('speaker') for t in result['turns']}
            if ids == {names[row['key']]}:
                correct += 1
            else:
                print('Missed', row['clip'], row['key'], result)
            continue
        times.append(time.monotonic() - start)
        ref = [(word, who) for t, word, who, _ in gold if row['key'] <= t < row['key'] + row['duration']]
        assert [word for word, _ in ref] == tokens(row['reference'])
        hyp = [(word, t.get('speaker')) for t in result['turns'] for word in spoken(t['text'])]
        for i, j in aligned([w for w, _ in ref], [w for w, _ in hyp]):
            pairs.append((ref[i][1], hyp[j][1]))
        if len(times) % 25 == 0:
            print(group, len(times), '/', len(rows), flush=True)
    if names:
        print(group, correct, 'of', len(rows)-len(names), 'fully attributed replies', flush=True)
        return
    ids = mapping(pairs)
    correct = sum(ids.get(track) == who for who, track in pairs)
    tracks = {track for _, track in pairs if track is not None}
    print(group, len(tracks), 'tracks,', correct, 'correct word + track,', len(pairs), 'correct words of',
          len(gold), 'reference, median', round(statistics.median(times), 3),
          'p95', round(statistics.quantiles(times, n=100)[94], 3), flush=True)


if __name__ == '__main__':
    manifest = json.loads((ROOT / 'manifest.json').read_text())
    with subprocess.Popen(['speech/.build/release/MobberSpeech'], stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE) as worker:
        for group in ['named', *ROOMS]:
            replay(worker, group, [r for r in manifest if r['group'] == group])
