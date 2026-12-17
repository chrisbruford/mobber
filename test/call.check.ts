import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

// Only the two synthetic players enter the test stream.
const dir = mkdtempSync(join(tmpdir(), 'mobber-call-'));
const players = [];
try {
  const tap = join(dir, 'tap');
  execFileSync('swiftc', ['-O', 'speech/CallAudio/AudioTap.swift', 'test/CallAudio/main.swift', '-Xlinker', '-sectcreate',
    '-Xlinker', '__TEXT', '-Xlinker', '__info_plist', '-Xlinker', 'speech/CallAudio/Info.plist', '-o', tap]);
  const speech = join(dir, 'speech.aiff');
  execFileSync('say', ['-v', 'Daniel', '-o', speech, 'The billing service needs to replay the original event for thirty days.']);
  for (const hz of [440, 997]) {
    const file = join(dir, hz + '.wav');
    const inputs = ['-f', 'lavfi', '-i', 'sine=frequency=' + hz + ':duration=10'];
    if (hz === 440) inputs.push('-i', speech, '-filter_complex', '[1]adelay=3000:all=1[s];[0][s]amix=inputs=2:normalize=0');
    execFileSync('ffmpeg', ['-loglevel', 'error', ...inputs, file]);
    players.push(spawn('/usr/bin/afplay', ['-v', '0.12', file]));
  }
  await wait(450);
  const child = spawn(tap, players.map(player => String(player.pid)), { stdio: ['pipe', 'pipe', 'inherit'] });
  const timeout = setTimeout(() => child.kill(), 65000);
  child.stdin.on('error', () => child.kill());
  const chunks: Buffer[] = [];
  try {
    let bytes = 0;
    for await (const chunk of child.stdout) {
      chunks.push(chunk);
      bytes += chunk.length;
      if (bytes >= 9 * 64000 && !child.stdin.writableEnded) child.stdin.end();
    }
    assert.ok(child.stdin.writableEnded, 'Capture ended before the test closed the control pipe.');
  } finally {
    clearTimeout(timeout);
    if (!child.stdin.writableEnded) child.stdin.end();
  }
  const pcm = Buffer.concat(chunks);
  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
  assert.ok(samples.length, 'No samples received from Core Audio. Check system audio permission for the host app and retry.');
  assert.ok(samples.length >= 7 * 16000 && samples.length < 12 * 16000, 'Expected a 16 kHz stream. Check audio permission and retry.');
  function amplitude(hz: number) {
    let re = 0, im = 0;
    for (const [i, value] of samples.subarray(4000, 20000).entries()) {
      const phase = i * hz * Math.PI * 2 / 16000;
      re += value * Math.cos(phase);
      im += value * Math.sin(phase);
    }
    return Math.hypot(re, im) / 8000;
  }
  const first = amplitude(440), second = amplitude(997);
  console.log({ seconds: samples.length / 16000, first, second });
  assert.ok(first > 0.0001 && second > 0.0001, 'Expected tones from both synthetic players');
  const input = 'check:call ' + pcm.toString('base64') + '\n';
  const result = JSON.parse(execFileSync('speech/.build/release/MobberSpeech', [], { input, timeout: 90000, encoding: 'utf8' }));
  const words = result.turns.map((turn: { text: string }) => turn.text).join(' ');
  console.log(result.engine, words);
  assert.match(words, /original event/i);
} finally {
  for (const player of players) if (player.exitCode === null) player.kill();
  rmSync(dir, { recursive: true, force: true });
}
