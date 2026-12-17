import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const folder = mkdtempSync(join(tmpdir(), 'mobber-speech-'));
function say(voice: string, text: string, rate = 172) {
  const file = join(folder, crypto.randomUUID() + '.aiff');
  execFileSync('say', ['-v', voice, '-r', String(rate), '-o', file, text]);
  return execFileSync('ffmpeg', ['-loglevel', 'error', '-i', file, '-ar', '16000', '-ac', '1', '-f', 'f32le', '-']);
}
function clip(audio: Buffer, id = '', session = 'meeting') {
  return [session, id, audio.toString('base64')].filter(Boolean).join(' ') + '\n';
}
interface Result { turns: { text: string; speaker?: string; start: number }[]; introduced?: string; error?: string; engine?: string; residentBytes?: number }
function ids(result: Result) { return [...new Set(result.turns.map(t => t.speaker))]; }
function silence(seconds: number) { return Buffer.alloc(seconds * 64000); }
function filter(audio: Buffer, effect: string) {
  return execFileSync('ffmpeg', ['-loglevel', 'error', '-ar', '16000', '-ac', '1', '-f', 'f32le',
    '-i', '-', '-af', effect, '-ar', '16000', '-f', 'f32le', '-'], { input: audio });
}

try {
  const intro = (name: string) => Buffer.concat([silence(0.5), say(name,
    'Hello everyone, my name is ' + name +
    '. Today we will discuss a change to how our service processes notifications during an outage.')], 10 * 64000);
  const statement = 'We should keep the original event for thirty days. That gives the team time to recover.';
  const a = say('Samantha', statement);
  const question = 'What happens if a customer is disconnected for longer than that?';
  const b = say('Daniel', question);
  const both = Buffer.concat([a, b]);
  const discussion = Buffer.concat([a, silence(0.75), b, silence(0.75), a]);
  const before = say('Daniel', statement);
  const after = say('Daniel', 'Do we need to change the schema? I would like to consider other options before we decide.', 198);
  const interrupted = Buffer.concat([before, silence(0.3), b, silence(1), after], 13 * 64000);
  const pitchChange = Buffer.concat([before, filter(b, 'asetrate=18240,aresample=16000'), after]);
  const quietGuest = Buffer.concat([before, filter(say('Samantha', question), 'volume=0.1'), after]);
  const paused = (voice: string, text: string, delay: number) =>
    Buffer.concat([silence(delay), say(voice, text)], 10 * 64000);
  const briefGuest = paused('Samantha', 'Okay, what about now?', 0);
  const long = Buffer.concat([both, both, both]);
  const sam = crypto.randomUUID();
  const dan = crypto.randomUUID();
  const input = [
    clip(both), clip(both), clip(long), clip(silence(6)),
    clip(intro('Samantha'), sam), clip(intro('Daniel'), dan),
    clip(silence(6), sam), clip(a.subarray(0, 64000), dan), clip(both, sam),
    clip(a), clip(b), clip(both), clip(discussion), clip(interrupted),
    clip(say('Samantha', question)),
    clip(say('Daniel', 'We have two services and multiple independent databases. So we would need to be able to replay our events.')),
    clip(intro('Samantha'), dan), clip(a),
    clip(a, '', 'other'),
    clip(intro('Daniel'), dan, 'room'), clip(pitchChange, '', 'room'), clip(quietGuest, '', 'room'),
    clip(intro('Samantha'), sam, 'room'), clip(quietGuest, '', 'room'),
    clip(paused('Daniel', 'Okay, what about now?', 3), '', 'room'),
    clip(paused('Samantha', 'Nice, I like that.', 5), '', 'room'),
    clip(paused('Daniel', 'Very interesting.', 4), '', 'room'),
    clip(paused('Daniel', 'Okay.', 1), '', 'room'),
    clip(intro('Daniel'), dan, 'visitor'), clip(briefGuest, '', 'visitor'),
    clip(briefGuest, '', 'unintroduced'),
    // The same voice on both tracks makes a shared or reset enrolment detectable.
    clip(intro('Samantha'), sam, 'hybrid'), clip(intro('Samantha'), dan, 'hybrid:call'),
    clip(a, '', 'hybrid'), clip(a, '', 'hybrid:call'), clip(a, '', 'hybrid'),
    clip(a, '', 'next:call'),
  ].join('');
  const output = execFileSync('speech/.build/release/MobberSpeech', [], { input, encoding: 'utf8', timeout: 120000 });
  const results: Result[] = output.trim().split('\n').map(line => JSON.parse(line));
  const engine = process.env.MOBBER_WHISPER_MODEL ? 'Whisper + SpeakerKit' : 'Cohere 2B + Nemotron';
  for (const result of results) {
    if (!result.turns.length) continue;
    assert.equal(result.engine, engine, 'check that setup has loaded both requested models');
    assert.ok(result.residentBytes && result.residentBytes > 0, 'report the speech process resident memory in bytes');
  }
  const [first, second, longer, quiet, introA, introB, silent, short, mixed, one, two, pair,
    discussionClip, cutOff, changedA, changedB, replacement, tied, other,
    host, solo, guest, guestIntro, namedGuest, shortDan, shortSam, shorter, word, onlyDan, visitor, noIntro] = results;
  assert.ok(first && second && longer && quiet && introA && introB && silent && short && mixed);
  assert.ok(one && two && pair && discussionClip && cutOff && changedA && changedB && replacement && tied && other);
  assert.match(first.turns[0]!.text, /original event/i);
  assert.match(first.turns[1]!.text, /disconnected/i);
  assert.ok(ids(first).every(Boolean));
  assert.equal(ids(first).length, 2);
  assert.deepEqual(ids(second), ids(first));
  assert.deepEqual(ids(longer), ids(first), 'changing clip length must not create extra speakers');
  assert.deepEqual(quiet.turns, []);
  assert.equal(introA.introduced, sam);
  assert.equal(introB.introduced, dan);
  for (const intro of [introA, introB, silent, short, mixed]) assert.deepEqual(intro.turns, []);
  for (const rejected of [silent, short, mixed]) assert.ok(rejected.error && !rejected.introduced);
  assert.deepEqual(ids(one), [sam]);
  assert.deepEqual(ids(two), [dan]);
  assert.deepEqual(ids(pair), [sam, dan]);
  assert.deepEqual(discussionClip.turns.map(t => t.speaker), [sam, dan, sam],
    'ten-second introductions must still match during a longer exchange');
  assert.deepEqual(ids(cutOff), [dan], 'missing word timings must not erase the only speaker');
  assert.match(cutOff.turns.map(t => t.text).join(' '), /change the schema/i);
  assert.deepEqual(ids(changedA), [sam]);
  assert.deepEqual(ids(changedB), [dan]);
  assert.equal(replacement.introduced, dan);
  assert.deepEqual(ids(tied), [undefined], 'two indistinguishable introductions must not produce a guessed name');
  assert.ok(other.turns.length && !ids(other).includes(sam));
  assert.ok(host && solo && guest && guestIntro && namedGuest);
  assert.equal(host.introduced, dan);
  assert.deepEqual(ids(solo), [dan], 'one voice changing pitch mid-sentence should keep its name');
  assert.match(solo.turns.map(t => t.text).join(' '), /customer is disconnected/i);
  const guestId = guest.turns[1]?.speaker;
  assert.ok(guestId && guestId !== dan);
  assert.deepEqual(guest.turns.map(t => t.speaker), [dan, guestId, dan]);
  assert.equal(guestIntro.introduced, sam);
  assert.deepEqual(namedGuest.turns.map(t => t.speaker), [dan, sam, dan]);
  assert.ok(shortDan && shortSam && shorter && word && onlyDan && visitor && noIntro);
  assert.deepEqual(ids(shortDan), [dan], 'a long pause must not change the speaker');
  assert.deepEqual(ids(shortSam), [sam], 'a short reply can be a different speaker');
  assert.ok(shortSam.turns[0]!.start >= 4.5, 'keep the original clock when removing silence for matching');
  assert.deepEqual(ids(shorter), [dan]);
  assert.match(word.turns[0]!.text, /okay/i);
  if (process.env.MOBBER_WHISPER_MODEL) assert.ok(word.turns.every(t => !t.speaker || t.speaker === dan));
  else assert.deepEqual(ids(word), [dan], 'a single word after a pause still matches the introduction');
  assert.equal(onlyDan.introduced, dan);
  assert.deepEqual(ids(visitor), [undefined], 'a brief unfamiliar voice should not get a name or a new number');
  assert.ok(noIntro.turns[0]!.speaker, 'anonymous sessions still support speaker discovery');
  const [roomIntro, callIntro, local, remote, localAgain, next] = results.slice(-6);
  assert.equal(roomIntro?.introduced, sam);
  assert.equal(callIntro?.introduced, dan);
  assert.deepEqual(ids(local!), [sam]);
  assert.deepEqual(ids(remote!), [dan]);
  assert.deepEqual(ids(localAgain!), [sam]);
  assert.ok(next!.turns.length && !ids(next!).includes(dan));
  console.log('Speaker continuity, introductions, short replies, sample rejection and session isolation passed.');
} finally {
  rmSync(folder, { recursive: true, force: true });
}
