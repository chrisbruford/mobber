import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

test('r rebuilds once at a time, a failed build keeps the server up and Ctrl+C stops it', { skip: process.platform !== 'darwin', timeout: 8000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'mobber-rebuild-'));
  const log = join(dir, 'log');
  // The first build fails and the second succeeds.
  writeFileSync(join(dir, 'pnpm'), `#!/bin/sh\necho "$@" >> ${log}\nsleep 0.5\n[ $(wc -l < ${log}) -gt 1 ]\n`);
  chmodSync(join(dir, 'pnpm'), 0o755);
  const probe = createServer().listen(0, '127.0.0.1');
  await once(probe, 'listening');
  const { port } = probe.address() as AddressInfo;
  probe.close();
  await once(probe, 'close');
  // script gives the server a terminal and its own process group. It refuses the socket that Node uses for stdin, so cat passes the keys on.
  const child = spawn('/bin/sh', ['-c', 'cat | script -q /dev/null "$0" server.ts', process.execPath], {
    env: { ...process.env, PATH: dir + ':' + process.env.PATH, PORT: String(port) }, stdio: ['pipe', 'pipe', 'inherit'],
  });
  const exited = once(child, 'exit');
  let output = '';
  child.stdout.on('data', data => { output += data; });
  async function shows(text: string) {
    while (!output.includes(text)) await once(child.stdout, 'data');
  }
  try {
    await shows('Press r');
    child.stdin.write('x');
    child.stdin.write('r');
    await shows('Rebuilding');
    child.stdin.write('r');
    await shows('Build failed');
    assert.equal(readFileSync(log, 'utf8'), 'build\n');
    assert.equal((await fetch('http://127.0.0.1:' + port + '/speakers')).status, 400);
    child.stdin.write('rr');
    await shows('Rebuilt.');
    assert.equal(readFileSync(log, 'utf8'), 'build\nbuild\n');
    child.stdin.write('x\x03');
    child.stdin.end();
    await exited;
    await assert.rejects(fetch('http://127.0.0.1:' + port + '/speakers'));
  } finally {
    child.kill();
    rmSync(dir, { recursive: true });
  }
});
