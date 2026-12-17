import test from 'node:test';
import assert from 'node:assert/strict';
import { take, unpack } from '../src/streams.ts';
import { newSession, transcriptBlocks } from '../src/session.ts';

test('System audio frames survive split floats, several frames per packet and a short tail', () => {
  const samples = Float32Array.from({ length: 4903 }, (_, i) => Math.sin(i));
  const bytes = new Uint8Array(samples.buffer);
  const partial = { buffer: new Uint8Array(6400), used: 0 };
  const frames = [bytes.slice(0, 3), bytes.slice(3, 15001), bytes.slice(15001)]
    .flatMap(chunk => [...unpack(chunk, partial)]);
  assert.deepEqual(frames.map(f => f.length), [1600, 1600, 1600]);
  assert.deepEqual(take(frames, 2), samples.slice(0, 3200));
  frames.push(new Float32Array(partial.buffer.buffer, 0, partial.used / 4));
  assert.deepEqual(take(frames, Infinity), samples.slice(3200));
  assert.equal(frames.length, 0);
});

test('a system audio paragraph stays distinct from earlier microphone clips even after reassignment', () => {
  const session = newSession();
  session.turns.push({ speaker: 'Sam', time: 0, text: 'In the room.' },
    { speaker: 'Sam', time: 1, text: 'On the call.', call: true },
    { speaker: 'Sam', time: 2, text: 'Still on the call.', call: true });
  assert.deepEqual(transcriptBlocks(session).map(b => b.text), ['In the room.', 'On the call. Still on the call.']);
});
