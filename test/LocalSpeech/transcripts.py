"""Summarise the frozen paired clips with the original WER scorer."""
from array import array
from collections import Counter
import hashlib
import json
from pathlib import Path
import random
import re
import statistics
import sys

from prepare import ROOT
from whisper_bench import distance, tokens

TERMS = [tokens(s) for s in Path(__file__).with_name('terms.txt').read_text().splitlines()]
SETS = {'room': ('room',), 'headset': ('headset',), 'meetings': ('room', 'headset'),
        'design': ('design',), 'reply': ('reply',), 'fresh': ('es', 'ts'), 'jargon': ('jargon',)}


def spoken(text):
    return tokens(re.sub(r'\[\s*(blank_audio|silence)\s*\]', ' ', text, flags=re.I))


def term_counts(words):
    return Counter({' '.join(t): sum(words[i:i+len(t)] == t for i in range(len(words))) for t in TERMS})


def score(row, model):
    r = json.loads((ROOT / f"{row['clip']}.{model}.json").read_text())
    assert r['clip'] == row['clip'] and r['seconds'] >= r['asr'] >= 0
    ref = tokens(row['reference'])
    text = spoken(r['text'])
    gold = term_counts(ref)
    found = term_counts(text)
    times = r['words']
    bad = any(w['start'] < 0 or w['end'] < w['start'] or w['end'] > row['duration']+.1 for w in times)
    timed = [t for w in times for t in tokens(w['text'])]
    onset = None
    if row['group'] == 'reply' and times:
        samples = array('f', (ROOT / (row['clip'] + '.f32')).read_bytes())
        onset = times[0]['start'] - next(i for i, x in enumerate(samples) if abs(x) > .01) / 16000
    return dict(words=len(ref), errors=distance(ref,text), empty=int(bool(ref) and not text),
                terms=sum(gold.values()), hits=sum((found & gold).values()), extra=sum((found-gold).values()),
                seconds=r['seconds'], asr=r['asr'], issue=int(bool(r.get('issue'))),
                untimed=int(bool(text) and not timed), mismatch=int(text!=timed), invalid=int(bad),
                **({'onsetError': onset} if onset is not None else {}))


def summarize(rows):
    t = Counter()
    for r in rows:
        t.update(r)
    p95 = sorted(r['seconds'] for r in rows)[(95*len(rows)-1)//100]
    return dict(n=len(rows), words=t['words'], errors=t['errors'], wer=round(t['errors']*100/t['words'],2),
                empty=t['empty'], median=round(statistics.median(r['seconds'] for r in rows),3),
                p95=round(p95,3), asrMedian=round(statistics.median(r['asr'] for r in rows),3),
                hits=t['hits'], terms=t['terms'], extra=t['extra'], issue=t['issue'],
                untimed=t['untimed'], mismatch=t['mismatch'], invalid=t['invalid'])


def report(models):
    manifest = json.loads((ROOT / 'manifest.json').read_text())
    for r in manifest:
        assert hashlib.sha256((ROOT / (r['clip'] + '.f32')).read_bytes()).hexdigest() == r['sha256']
    results = {}
    for model in models:
        fresh = model == 'small' or (ROOT / f'es-000.{model}.json').exists()
        entries = [r for r in manifest if r['group'] != 'named' and (fresh or r['group'] not in SETS['fresh'])]
        results[model] = {r['clip']: score(r,model) for r in entries}
        for label, groups in SETS.items():
            subset = [results[model][r['clip']] for r in entries if r['group'] in groups]
            if subset:
                print(model, label, summarize(subset))
                if label == 'reply':
                    offsets = [abs(r['onsetError']) for r in subset if 'onsetError' in r]
                    print('Timed replies', len(offsets), 'over 0.5 s', sum(o > .5 for o in offsets),
                          'worst deviation (s)', round(max(offsets, default=0), 3))
    return results


def sensitivity(results, a, b):
    # Resample the same clips for both models, keeping each recording's clip count fixed.
    groups = [[key for key in results[a] if key.startswith(group+'-')] for group in SETS['meetings']]
    rng = random.Random(20261216)
    gaps = []
    for _ in range(5000):
        sample = [key for g in groups for key in rng.choices(g, k=len(g))]
        diff = sum(results[a][k]['errors']-results[b][k]['errors'] for k in sample)
        gaps.append(100*diff/sum(results[a][k]['words'] for k in sample))
    gaps.sort()
    print(a, 'minus', b, 'WER points, central 95% of paired resamples', round(gaps[125],2), round(gaps[4874],2))


if __name__ == '__main__':
    assert sum(term_counts(tokens('Redis and Redis and dead letter queue')).values()) == 3
    results = report(sys.argv[1:] or ['small','nano','cohere','ultra','glossary'])
    if not sys.argv[1:]:
        (ROOT / 'scores.json').write_text(json.dumps(results,indent=1))
        for pair in [('small','cohere'), ('nano','cohere'), ('ultra','glossary')]:
            sensitivity(results, *pair)
