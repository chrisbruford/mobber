import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { packaged, speechStatus, tapPath } from './setup.ts';
import { discoverLocal, infer, requestBody, stopInference } from './inference.ts';
import { cachedModels, correctionModel } from './discovery.ts';
import { isClaudeModel } from './src/models.ts';
import { checkpoint, discoverClaude } from './claude.ts';
import { addServer, checkServer, claudeServers, listSources, pickPaths, prepareSources, removeSource } from './sources.ts';
import { introducedSpeakers, transcribe } from './speech.ts';

const host = '127.0.0.1';
const port = Number(process.env.PORT || 4317);
const address = host + ':' + port;
if (packaged && process.argv.includes('--help')) {
  console.log('Usage: mobber [--no-open]\nStarts Mobber on 127.0.0.1. Set PORT to override 4317. Press Ctrl+C to quit.');
  process.exit(0);
}
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT must be between 1 and 65535.');
  process.exit(1);
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const types: Record<string,string> = { js:'text/javascript', css:'text/css', html:'text/html', svg:'image/svg+xml' };
const localModels = cachedModels(discoverLocal);
const claudeModels = cachedModels(discoverClaude);
let reviewing = false;
let stopReview = () => {};
let capturing = false;

for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.once(signal, () => {
    stopInference();
    stopReview();
    process.kill(process.pid, signal);
  });
}

function watchKeys() {
  let building = false;
  console.log('Press r to rebuild the UI, Ctrl+C to quit.');
  process.stdin.setRawMode(true).setEncoding('utf8').on('data', keys => {
    // Quick presses can arrive together.
    if (keys.includes('\x03')) {
      // Raw mode turns off the terminal's own Ctrl+C, which also stops the child processes.
      process.stdin.setRawMode(false);
      process.kill(0, 'SIGINT');
    }
    if (!keys.includes('r') || building) return;
    building = true;
    console.log('Rebuilding…');
    spawn('pnpm build', { shell: true, stdio: ['ignore', 'inherit', 'inherit'] }).on('close', code => {
      building = false;
      console.log(code ? 'Build failed. See the errors above.' : 'Rebuilt. Refresh the browser when you are ready.');
    });
  });
}

createServer(async (req, res) => {
  function fail(status: number, error: string) {
    res.statusCode = status;
    res.end(JSON.stringify({ error }) + '\n');
  }
  res.setHeader('Content-Security-Policy', "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; connect-src 'self'; form-action 'none'");
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-store');
  if (req.headers.host !== address) return fail(403, 'Use the local Mobber URL.');
  const path = req.url ?? '';
  if (req.method === 'GET') {
    if (path === '/speakers') {
      const id = req.headers['x-session'];
      if (typeof id !== 'string' || !uuid.test(id)) return fail(400, 'Invalid session.');
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify(introducedSpeakers(id)));
    }
    const file = path === '/' ? '/index.html' : path;
    if (!/^\/(?:index\.html|mic\.js|mark\.svg|assets\/[\w-]+\.(?:js|css))$/.test(file)) return fail(404, 'Not found');
    try {
      const data = await readFile(join(import.meta.dirname, 'dist', file));
      res.setHeader('Content-Type', types[file.split('.').pop()!]! + '; charset=utf-8');
      res.end(data);
    } catch { fail(404, 'Run pnpm build.'); }
    return;
  }
  if (req.method !== 'POST' || req.headers.origin !== 'http://' + address || req.headers['x-mobber'] !== '1') {
    return fail(403, 'Local operator requests only.');
  }
  res.setHeader('Content-Type', 'application/json');
  try {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 16000 * 4 * 25) return fail(413, 'Input is too long. Try a shorter excerpt.');
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    if (path === '/setup' || path === '/setup/speech') {
      if (body.length) return fail(400, 'Setup takes no input.');
      return res.end(JSON.stringify(speechStatus(path === '/setup/speech')));
    }
    if (path === '/models/local' || path === '/models/claude') {
      if (body.length) return fail(400, 'Model discovery takes no input.');
      const discover = path === '/models/local' ? localModels : claudeModels;
      const {ids,defaultId} = await discover(req.headers['x-refresh'] === '1');
      if (defaultId) res.setHeader('X-Default-Model',defaultId);
      return res.end(JSON.stringify(ids));
    }
    if (path === '/system-audio') {
      const id = req.headers['x-session'];
      if (body.length || typeof id !== 'string' || !uuid.test(id)) return fail(400, 'Invalid system audio request.');
      if (capturing) return fail(409, 'System audio is already active. Use one operator tab.');
      if (res.destroyed) return;
      capturing = true;
      const child = spawn(tapPath);
      let message = 'Check system audio recording permission for the app running Mobber.';
      child.on('error', () => { message = 'Run pnpm call to build system audio capture on this Mac.'; });
      child.stdin.on('error', () => child.kill());
      child.stderr.on('data', data => { message = data.toString().trim(); });
      const startup = setTimeout(() => child.kill(), 60000);
      child.stdout.once('data', () => clearTimeout(startup));
      res.setHeader('Content-Type', 'application/octet-stream');
      res.on('close', () => {
        child.stdin.end();
        if (child.exitCode === null) setTimeout(() => child.kill(), 1000).unref();
      });
      child.on('close', () => {
        clearTimeout(startup);
        capturing = false;
        if (res.destroyed) return;
        if (res.headersSent) return res.end();
        res.setHeader('Content-Type', 'application/json');
        fail(503, message);
      });
      child.stdout.pipe(res, { end: false });
      return;
    }
    if (path === '/speech' || path === '/speakers') {
      const id = req.headers['x-session'];
      if (!body.length || body.length % 4 || typeof id !== 'string' || !uuid.test(id)) return fail(400, 'Invalid audio request.');
      const source = req.headers['x-source'] ?? 'mic';
      if (source !== 'mic' && source !== 'call') return fail(400, 'Invalid audio source.');
      const speaker = path === '/speakers' ? req.headers['x-speaker'] : undefined;
      if (path === '/speakers' && (typeof speaker !== 'string' || !uuid.test(speaker))) {
        return fail(400, 'Invalid speaker.');
      }
      return res.end(JSON.stringify(await transcribe(id, body, typeof speaker === 'string' ? speaker : undefined, source === 'call')));
    }
    if (path === '/corrections' || path === '/corrections/claude' || path === '/corrections/stop') {
      const owner = req.headers['x-session'];
      if (typeof owner !== 'string' || !uuid.test(owner) || body.length > 40000) return fail(400, 'Invalid correction check.');
      if (path === '/corrections/stop') {
        stopInference(owner);
        return res.end('{}');
      }
      const remote = path === '/corrections/claude';
      const {ids} = await (remote ? claudeModels() : localModels());
      const model = correctionModel(ids,remote,req.headers['x-model']);
      if (!model) return fail(400, 'Invalid correction model.');
      const check = requestBody(JSON.parse(body.toString()), model);
      if (!check) return fail(400, 'Invalid correction check.');
      if (res.destroyed) return;
      const controller = new AbortController();
      res.on('close', () => controller.abort());
      const result = await infer(owner,check,controller.signal);
      if (!res.destroyed) res.end(JSON.stringify(result));
      return;
    }
    if (path.startsWith('/sources')) {
      const controller = new AbortController();
      res.on('close', () => controller.abort());
      const input = body.length ? JSON.parse(body.toString()) ?? {} : {};
      if (path === '/sources/servers') return res.end(JSON.stringify(await claudeServers(controller.signal)));
      if (path === '/sources/check') return res.end(JSON.stringify(await checkServer(input, controller.signal)));
      let added: string[] = [];
      if (path === '/sources/pick') added = await pickPaths(controller.signal);
      else if (path === '/sources/add') added = [await addServer(input)];
      else if (path === '/sources/remove') await removeSource(input.id);
      else if (path !== '/sources') return fail(404, 'Not found');
      return res.end(JSON.stringify({ added, sources: listSources() }));
    }
    if (path !== '/checkpoint') return fail(404, 'Not found');
    const { prompt, session, challenge, model, sources = [], investigate } = JSON.parse(body.toString()) ?? {};
    if (model !== undefined && (!isClaudeModel(model) || !(await claudeModels()).ids.includes(model))) {
      return fail(400, 'Claude model unavailable. Choose another model.');
    }
    if (res.destroyed) return;
    if (reviewing) return fail(409, 'A checkpoint is already running.');
    if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 200000 ||
        !Array.isArray(sources) || sources.length > 100 || !sources.every(id => typeof id === 'string' && uuid.test(id)) ||
        (investigate !== undefined && (typeof investigate !== 'string' || investigate.length > 200000)) ||
        (session !== undefined && (typeof session !== 'string' || !uuid.test(session)))) {
      return fail(400, 'Invalid checkpoint or too much text for one checkpoint.');
    }
    reviewing = true;
    const controller = new AbortController();
    res.on('close', () => controller.abort());
    res.setHeader('Content-Type', 'application/x-ndjson');
    const emit = (event: object) => { res.write(JSON.stringify(event) + '\n'); };
    // Quitting must not leave Claude running or a copied file behind.
    stopReview = () => controller.abort();
    let launch;
    try {
      launch = sources.length ? await prepareSources(sources, controller.signal) : undefined;
      if (sources.length && !launch) throw Error('Those sources are missing. Check Sources, then retry.');
      for (const name of launch?.missing ?? []) emit({ notice: name + ' is missing, so Claude didn’t read it.' });
      emit(await checkpoint({ prompt, resume: session, challenge: challenge === true, model, investigate }, controller.signal, emit, launch));
    } finally {
      launch?.clean();
      reviewing = false;
    }
    res.end();
  } catch (error) {
    if (!res.destroyed) fail(500, error instanceof Error && !(error instanceof SyntaxError) ? error.message : 'Invalid response or request.');
  }
}).on('error', (error: NodeJS.ErrnoException) => {
  console.error(error.code === 'EADDRINUSE' ? 'Port ' + port + ' is busy. Stop the other server or set PORT.' : error.message);
  process.exitCode = 1;
}).listen(port, host, () => {
  const url = 'http://' + address;
  console.log('Mobber ready at ' + url);
  if (!packaged && process.stdin.isTTY) watchKeys();
  if (!packaged || process.argv.includes('--no-open')) return;
  const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(command, [url], { stdio: 'ignore' }).on('error', () => console.log('Open ' + url + ' in your browser.'));
});
