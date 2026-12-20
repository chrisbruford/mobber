import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { accessSync, constants, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';

const dir = mkdtempSync(join(tmpdir(), 'mobber-cli-'));
try {
  const {version} = JSON.parse(readFileSync('package.json','utf8'));
  const archive = resolve('.mobber/chrisbruford-mobber-' + version + '.tgz');
  execFileSync('npm',['install','--offline','--ignore-scripts','--no-audit','--no-fund','--cache',join(dir,'cache'),'--prefix',dir,archive]);
  for (const helper of ['MobberSpeech', 'MobberSystemAudio']) {
    accessSync(join(dir, 'node_modules/@chrisbruford/mobber', helper), constants.X_OK);
  }
  const bin = join(dir,'node_modules/.bin/mobber');
  assert.match(execFileSync(bin,['--help'],{cwd:dir,encoding:'utf8',timeout:5000}), /--no-open/);
  const probe = createServer().listen(0,'127.0.0.1');
  await once(probe,'listening');
  const address = probe.address();
  assert.ok(address && typeof address !== 'string');
  probe.close();
  await once(probe,'close');
  const origin = 'http://127.0.0.1:' + address.port;
  const child = spawn(process.execPath,[bin,'--no-open'],{cwd:dir,env:{HOME:dir,PORT:String(address.port),PATH:''},timeout:15000});
  try {
    const [line] = await once(createInterface({input:child.stdout}),'line');
    assert.equal(line, 'Mobber ready at ' + origin);
    const html = await (await fetch(origin)).text();
    const path = html.match(/src="(\/assets\/[^"]+.js)"/)?.[1];
    assert.ok(path);
    assert.equal((await fetch(origin + path)).status,200);
    const headers = {'X-Mobber':'1',origin};
    const post = (route: string, body = '') => fetch(origin + route,{method:'POST',headers,body});
    assert.equal((await fetch(origin + '/setup/speech',{method:'POST'})).status,403);
    assert.equal((await post('/setup/speech','unexpected')).status,400);
    const status = await (await post('/setup')).json();
    assert.equal(status.ready,false);
    assert.equal(status.progress,'');
    assert.equal(status.installed, status.supported);
    assert.equal(status.systemAudio, status.supported);
    assert.equal((await fetch(origin + '/MobberSpeech')).status,404);
    console.log('CLI starts outside the checkout. Assets, setup and loopback restrictions passed.');
  } finally { child.kill(); }
} finally { rmSync(dir,{recursive:true,force:true}); }
