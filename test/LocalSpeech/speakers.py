"""Compare track identity on the same recognised words. This is not time-based DER."""
from array import array
from collections import Counter
import json
import sys
import xml.etree.ElementTree as ET
import zipfile
from prepare import CACHE, ROOT, ROOMS
from transcripts import spoken
from whisper_bench import tokens, distance


def aligned(ref, hyp):
    # Trace one minimum edit path, retaining exact matches only.
    costs = [list(range(len(hyp) + 1))]
    for i, a in enumerate(ref, 1):
        prev, row = costs[-1], [i]
        for j, b in enumerate(hyp, 1):
            row.append(min(row[-1]+1, prev[j]+1, prev[j-1]+(a != b)))
        costs.append(row)
    i, j = len(ref), len(hyp)
    assert costs[-1][-1] == distance(ref, hyp)
    while i and j:
        same = ref[i-1] == hyp[j-1]
        if costs[i][j] == costs[i-1][j-1]+(not same):
            if same:
                yield i-1, j-1
            i, j = i-1, j-1
        elif costs[i][j] == costs[i-1][j]+1:
            i -= 1
        else:
            j -= 1


def reference(group):
    recording = ROOMS[group][0].split('.')[0]
    result = []
    with zipfile.ZipFile(CACHE / 'ami.zip') as archive:
        for label in 'ABCD':
            xml = ET.fromstring(archive.read(f'words/{recording}.{label}.words.xml'))
            runs = []
            for word in xml.findall('w'):
                if word.get('punc') == 'true' or not word.text:
                    continue
                start, end = float(word.get('starttime')), float(word.get('endtime'))
                if not runs or start - runs[-1][-1][1] > .5:
                    runs.append([])
                runs[-1].append((start, end, word.text))
            for run in runs:
                short = run[-1][1] - run[0][0] <= 1.0
                for start, end, word in run:
                    result.extend(((start+end)/2, token, label, short) for token in tokens(word))
    return sorted(result, key=lambda x: x[0])


def read_scores(group, rows):
    probs = array('f', (ROOT / (group + '.prob')).read_bytes())
    assert abs(len(probs)/800 - sum(r['duration'] for r in rows)) < .11
    return probs


def nemotron(probs, start, end):
    # Arrival-ordered channel with the most total activity over this word.
    a, b = max(0, round(start*100)), round(end*100)
    window = probs[8*a:8*max(a+1, b)]
    if not window or max(window) < .5:
        return None
    return max(range(8), key=lambda k: sum(window[k::8]))


def baseline(spans, word):
    middle = (word['start'] + word['end']) / 2
    if spans:
        return min(spans, key=lambda s: max(s['start']-middle, middle-s['end'])).get('id')


def mapping(pairs):
    # Maximum word agreement, one global one-to-one assignment for the entire meeting.
    counts = Counter((p, a) for a, p in pairs if p is not None)
    best = {frozenset(): (0, {})}
    for p in dict.fromkeys(p for p, _ in counts):
        for used, (score, ids) in list(best.items()):
            for a in sorted(set('ABCD') - used):
                new = used | {a}
                value = score + counts[p, a]
                if value > best.get(new, (0, {}))[0]:
                    best[new] = value, {**ids, p: a}
    return max(best.values(), key=lambda pair: pair[0])[1]


def evaluate(group, rows, model='small'):
    probs = read_scores(group, rows)
    gold = reference(group)
    matched = []
    for row in rows:
        start = row['key']
        ref = [w for w in gold if start <= w[0] < start + row['duration']]
        assert [w[1] for w in ref] == tokens(row['reference']), row['clip']
        r = json.loads((ROOT / (row['clip'] + '.' + model + '.json')).read_text())
        hyp = [(token, w) for w in r['words'] for token in tokens(w['text'])]
        # Keep timed matches also present in the returned transcript.
        timed = dict(aligned(spoken(r['text']), [t for t, _ in hyp]))
        for i, j in aligned(tokens(row['reference']), spoken(r['text'])):
            if j not in timed:
                continue
            word = hyp[timed[j]][1]
            # A padded timestamp must never reach into the next clip.
            if not 0 <= word['start'] < row['duration'] or word['end'] < word['start']:
                continue
            offset = start - ROOMS[group][1]
            track = nemotron(probs, offset + word['start'], offset + min(row['duration'], word['end']))
            matched.append((ref[i][2], ref[i][3], baseline(r['spans'], word), track))
    print(group, len(matched), 'paired words of', len(gold), 'reference words')
    for col, model in [(2,'SpeakerKit'), (3,'Nemotron')]:
        ids = mapping([(m[0], m[col]) for m in matched])
        counts = Counter(m[col] for m in matched if m[col] is not None)
        print(model, 'words per track', sorted(counts.values(), reverse=True))
        for label, subset in [('all', matched), ('short', [w for w in matched if w[1]])]:
            correct = sum(ids.get(w[col]) == w[0] for w in subset)
            unknown = sum(w[col] is None for w in subset)
            print(label, correct, 'right', len(subset)-correct-unknown, 'wrong', unknown, 'unknown',
                  f'{100*correct/len(subset):.2f}% right')


def named(rows, model):
    probs = read_scores('named', rows)
    labels = {}
    scores = [Counter(), Counter()]
    for i, row in enumerate(rows):
        start = i*10
        if row['intro']:
            id = nemotron(probs, start, start+10)
            assert id is not None and id not in labels
            labels[id] = row['key']
            continue
        r = json.loads((ROOT / (row['clip'] + '.' + model + '.json')).read_text())
        words = [w for w in r['words'] if tokens(w['text'])]
        for pos in range(2):
            ids = [baseline(r['spans'], w) if pos == 0 else
                   labels.get(nemotron(probs, start + w['start'], start + min(10, w['end']))) for w in words]
            if not ids:
                key = 'missing'
            elif any(id is not None and id != row['key'] for id in ids):
                key = 'wrong'
            else:
                key = 'unknown' if None in ids else 'right'
            scores[pos][key] += 1
    print('Fixed introductions, 32 replies. SpeakerKit then Nemotron', scores)


if __name__ == '__main__':
    assert list(aligned(['no','yes'],['hey','no','yes'])) == [(1,2),(0,1)]
    assert mapping([('A',0),('A',1),('B',0),('B',0),('A',None)]) == {0:'B',1:'A'}
    manifest = json.loads((ROOT / 'manifest.json').read_text())
    for model in sys.argv[1:] or ['small']:
        print('Transcription:', model)
        for group in [*ROOMS, 'named']:
            rows = [r for r in manifest if r['group'] == group]
            if group == 'named':
                named(rows, model)
            else:
                evaluate(group, rows, model)
