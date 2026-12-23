import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after } from 'node:test';
import { claudeArgs } from '../claude.ts';
import { Evidence } from '../evidence.ts';
import { addChallenge, reviewText } from '../src/challenge.ts';
import { designMarkdown, exportDesign, parseSuggestions } from '../src/design.ts';
import { referenceLabel, referenceParts, toolKind, type Reference } from '../src/linked.ts';
import { exportNotes, finishReview, newSession, prepare, type Review } from '../src/session.ts';
import { startServer } from './server.ts';

// Use a separate home folder. Fake commands record what the server asks Claude and the Keychain to do.
const home = realpathSync(mkdtempSync(join(tmpdir(), 'mobber-sources-')));
const bin = join(home, 'bin');
const log = join(home, 'claude.log');
mkdirSync(bin);
after(() => rmSync(home, { recursive: true, force: true }));

function command(name: string, code: string) {
  writeFileSync(join(bin, name), '#!' + process.execPath + '\n' + code);
  chmodSync(join(bin, name), 0o755);
}

command('claude', `
const fs = require('node:fs'), readline = require('node:readline');
const args = process.argv.slice(2), at = flag => args[args.indexOf(flag) + 1];
if (args[0] === 'auth') { console.log('{"loggedIn":true,"authMethod":"claude.ai","apiProvider":"firstParty"}'); process.exit(); }
const say = o => console.log(JSON.stringify(o));
const plan = JSON.parse(fs.readFileSync(process.env.HOME + '/plan.json', 'utf8'));
const settings = args.includes('--settings') ? at('--settings') : '{}';
const record = { args, cwd: process.cwd(), settings: JSON.parse(settings[0] === '{' ? settings : fs.readFileSync(settings, 'utf8')),
  tokens: Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('MOBBER_SOURCE_'))) };
const own = Object.entries(JSON.parse(args.includes('--mcp-config') ? at('--mcp-config') : '{}').mcpServers ?? {});
readline.createInterface({ input: process.stdin }).on('line', line => {
  let m; try { m = JSON.parse(line); } catch { return; }
  if (m.request?.subtype === 'mcp_status') {
    const status = [...own.map(([name, c]) => ({ name, status: plan.refuse ? 'failed' : 'connected', config: c, tools: plan.tools })),
      ...(args.includes('--strict-mcp-config') ? [] : plan.connectors ?? [])];
    say({ type: 'control_response', response: { request_id: m.request_id, subtype: 'success', response: { mcpServers: status } } });
  }
  if (m.type !== 'user') return;
  record.prompt = m.message.content;
  const dirs = args.flatMap((a, i) => a === '--add-dir' ? [args[i + 1]] : []);
  record.files = dirs.map(d => fs.readdirSync(d));
  fs.appendFileSync(process.env.HOME + '/claude.log', JSON.stringify(record) + '\\n');
  if (plan.hang) { setInterval(() => {}, 1000); return fs.writeFileSync(process.env.HOME + '/hanging', String(process.pid)); }
  const check = args.includes('--no-session-persistence');
  if (check && plan.failCheck && m.message.content.includes(plan.failCheck)) process.exit(1);
  for (const [i, read] of (check ? plan.checkReads ?? [] : plan.reads ?? []).entries()) {
    say({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't' + i, name: 'Read', input: { file_path: dirs[read.dir] + '/' + read.path } }] } });
    say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't' + i, content: read.text, is_error: !!read.error }] } });
  }
  const output = check ? plan.findings : plan.output;
  if (!output) process.exit(1);
  say({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'tool_use', name: 'Read' } } });
  say({ type: 'stream_event', event: { delta: { type: 'input_json_delta', partial_json: '{"answer":"not the answer"}' } } });
  say({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'tool_use', name: 'StructuredOutput' } } });
  say({ type: 'stream_event', event: { delta: { type: 'input_json_delta', partial_json: JSON.stringify(output) } } });
  say({ type: 'result', session_id: '11111111-1111-4111-8111-111111111111', structured_output: output });
});`);
command('security', `
const fs = require('node:fs'), file = process.env.HOME + '/keychain.json';
const items = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file)) : {};
const args = process.argv.slice(2), id = a => a[a.indexOf('-a') + 1];
fs.appendFileSync(process.env.HOME + '/security.log', args.join(' ') + '\\n');
if (args[0] === '-i') {
  const a = fs.readFileSync(0, 'utf8').trim().split(' ');
  items[id(a)] = Buffer.from(a[a.indexOf('-X') + 1], 'hex').toString();
} else if (args[0] === 'find-generic-password') { if (!items[id(args)]) process.exit(44); console.log(items[id(args)]); }
else delete items[id(args)];
fs.writeFileSync(file, JSON.stringify(items));`);
command('osascript', `console.log(require('node:fs').readFileSync(process.env.HOME + '/picked.json', 'utf8'));`);

const plan = (value: object) => writeFileSync(join(home, 'plan.json'), JSON.stringify(value));
const calls = () => existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : [];
const env = { HOME: home, TMPDIR: join(home, 'tmp'), PATH: bin + ':' + process.env.PATH };
mkdirSync(env.TMPDIR);

async function start() {
  const { child, origin } = await startServer(env);
  const post = async (path: string, body?: object) => {
    const res = await fetch(origin + path, { method: 'POST', headers: { origin, 'X-Mobber': '1' }, body: body && JSON.stringify(body) });
    return (await res.text()).trim().split('\n').map(line => JSON.parse(line));
  };
  const pick = async (...paths: string[]) => {
    writeFileSync(join(home, 'picked.json'), JSON.stringify(paths));
    return (await post('/sources/pick'))[0];
  };
  return { origin, post, pick, stop: async (signal: NodeJS.Signals = 'SIGTERM') => {
    if (child.exitCode !== null || child.signalCode) return;
    child.kill(signal);
    await once(child, 'close');
  } };
}
const mac = process.platform === 'darwin' ? {} : { skip: 'The file window and Keychain need macOS.' };

test('saved sources survive a restart, and a request limits Claude to them', mac, async () => {
  const repo = join(home, 'work/billing');
  mkdirSync(join(repo, 'build (old) [1]'), { recursive: true });
  mkdirSync(join(repo, 'vendor/inner'), { recursive: true });
  for (const [path, text] of Object.entries({ '.gitignore': 'build*\n*.key\n', 'a.ts': 'one\ntwo\n', '.env': 'KEY=x', 'my secret!.key': 'x',
    'build (old) [1]/out.js': 'x', 'vendor/inner/.gitignore': 'private.txt\n', 'vendor/inner/private.txt': 'x' })) writeFileSync(join(repo, path), text);
  for (const dir of [repo, join(repo, 'vendor/inner')]) execFileSync('git', ['init', '-q', dir]);
  writeFileSync(join(home, 'work/notes.md'), 'note\n');
  writeFileSync(join(home, 'work/private.md'), 'private\n');
  symlinkSync(repo, join(home, 'work/link'));

  let app = await start();
  try {
    assert.deepEqual((await app.post('/sources'))[0], { added: [], sources: [] });
    for (const [path, reason] of [[home, /all of it/], ['/', /all of it/], [join(repo, '.env'), /\.env/], [join(repo, '.git'), /\.git/]] as const) {
      assert.match((await app.pick(path)).error, reason);
    }
    assert.deepEqual((await app.post('/sources'))[0].sources, []);
    const { added, sources } = await app.pick(repo, join(home, 'work/notes.md'));
    assert.deepEqual(sources.map((s: object) => ({ ...s, id: undefined })), [
      { id: undefined, kind: 'folder', name: 'billing', detail: '~/work/billing' },
      { id: undefined, kind: 'file', name: 'notes.md', detail: '~/work/notes.md' }]);
    assert.deepEqual((await app.pick(join(home, 'work/link'))).added, [added[0]], 'A second path to the same folder is the same source');
    assert.equal(statSync(join(home, '.mobber/sources.json')).mode & 0o777, 0o600);
    await app.stop();
    app = await start();
    assert.deepEqual((await app.post('/sources'))[0].sources, sources);

    plan({ reads: [{ dir: 0, path: 'a.ts', text: '     1\tone\n     2\ttwo' }, { dir: 1, path: 'notes.md', text: '1\tnote' }, { dir: 0, path: 'b.ts', text: 'denied', error: true }],
      output: { answer: 'Seen.', references: [{ source: 'billing', location: 'a.ts', line: 2 }, { source: 'billing', location: 'b.ts', line: 1 }], changes: [
        { section: 'risks', target: 0, text: 'Kept', sources: [], references: [{ source: 'notes.md', location: 'notes.md', line: 1 }] },
        { section: 'risks', target: 0, text: 'Not opened', sources: [], references: [{ source: 'billing', location: 'b.ts', line: 1 }] },
        { section: 'risks', target: 0, text: 'From the room', sources: [1], references: [{ source: 'billing', location: 'a.ts', line: 99 }] }] } });
    const events = await app.post('/checkpoint', { prompt: 'Check it', sources: added });
    assert.deepEqual(events.slice(0, -1), [{ opened: 'billing/a.ts' }, { opened: 'notes.md' }, { delta: 'Seen.' }]);
    const reply = events.at(-1);
    assert.deepEqual(reply.references, [{ source: 'billing', location: 'a.ts', line: 2, lines: [[1, 'one'], [2, 'two']] }]);
    assert.deepEqual(reply.changes.map((c: { text: string; references: object[] }) => [c.text, c.references.length]), [['Kept', 1], ['From the room', 0]]);
    assert.equal(reply.unverified, 1);

    const call = calls().at(-1);
    const flag = (name: string) => call.args[call.args.indexOf(name) + 1];
    assert.equal(call.cwd, join(home, '.mobber/claude'));
    assert.ok(!call.args.includes('--safe-mode'));
    assert.ok(call.args.includes('--restricted') && call.args.includes('--strict-mcp-config'));
    assert.equal(flag('--setting-sources'), '');
    assert.equal(flag('--permission-prompts'), 'none');
    assert.equal(flag('--tools'), 'Read,Grep,Glob');
    assert.equal(flag('--allowedTools'), 'Read,Grep,Glob');
    assert.deepEqual(call.files[1], ['notes.md'], 'One file must not expose the files beside it');
    const { deny } = call.settings.permissions;
    for (const rule of ['/**/.[eE][nN][vV]*', '/**/.git', '/**/.git/**', '/my secret\\!.key', '/build \\(old\\) \\[1\\]/**', '/vendor/inner/private.txt']) {
      assert.ok(deny.includes('Read(/' + repo + rule + ')'), rule + ' should be blocked');
    }
    assert.ok(!deny.some((rule: string) => rule.includes('a.ts')));
    assert.deepEqual(execFileSync('ls', [env.TMPDIR], { encoding: 'utf8' }), '', 'Copies and settings must not outlive the call');

    // A moved folder stays in the list and out of the request.
    renameSync(repo, repo + '-moved');
    assert.equal((await app.post('/sources'))[0].sources[0].missing, true);
    const later = await app.post('/checkpoint', { prompt: 'Again', sources: added });
    assert.match(later[0].notice, /billing is missing/);
    assert.equal(calls().at(-1).files.length, 1);
    const before = calls().length;
    assert.match((await app.post('/checkpoint', { prompt: 'Again', sources: [added[0]] }))[0].error, /missing/);
    assert.match((await app.post('/checkpoint', { prompt: 'Again', sources: ['../etc'] }))[0].error, /Invalid/);
    assert.equal(calls().length, before);

    // If Git cannot say what it ignores, nothing may be sent.
    renameSync(repo + '-moved', repo);
    writeFileSync(join(repo, '.git/config'), 'broken [');
    assert.match((await app.post('/checkpoint', { prompt: 'Again', sources: added })).at(-1).error, /Nothing was sent/);
    assert.equal(calls().length, before);

    plan({ output: { answer: 'Plain.', changes: [] } });
    await app.post('/checkpoint', { prompt: 'No sources' });
    assert.equal(calls().length, before, 'A plain request keeps its text input');

    assert.deepEqual((await app.post('/sources/remove', { id: added[0] }))[0].sources.map((s: { name: string }) => s.name), ['notes.md']);
    writeFileSync(join(home, '.mobber/sources.json'), '{broken');
    assert.match((await app.post('/sources'))[0].error, /Couldn’t read/);
    assert.match((await app.pick(repo)).error, /Couldn’t read/);
    assert.equal(readFileSync(join(home, '.mobber/sources.json'), 'utf8'), '{broken', 'A damaged list must not be replaced');
    rmSync(join(home, '.mobber/sources.json'));
  } finally { await app.stop(); }
});

test('a server source keeps its token out of the browser, files and arguments, and can only read', mac, async () => {
  const token = 'fictional-token-123';
  const tools = [{ name: 'find', annotations: { readOnly: true } }, { name: 'fetch_url', annotations: { readOnly: true, openWorld: true } },
    { name: 'delete', annotations: { destructive: true } }, { name: 'mystery' }];
  // A comma or space would add another server's tool to Claude's allowed list.
  const forged = ['find,mcp__other__send', 'find mcp__other__send', ''].map(name => ({ name, annotations: { readOnly: true } }));
  plan({ tools: [...tools, ...forged], output: { answer: 'Done.', references: [], changes: [] } });
  const app = await start();
  try {
    for (const url of ['http://example.com/mcp', 'https://user:pass@example.com/mcp', 'https://example.com/mcp?key=1', 'https://*/mcp', 'nope']) {
      assert.ok((await app.post('/sources/check', { url, token }))[0].error, url);
    }
    const connect = async () => (await app.post('/sources/check', { name: 'Tickets', url: 'https://example.com/mcp', token }))[0];
    const found = await connect();
    assert.deepEqual(found.tools, [{ name: 'find', kind: 'read' }, { name: 'fetch_url', kind: 'open' }, { name: 'delete', kind: 'change' }, { name: 'mystery', kind: 'unknown' }]);
    assert.match((await app.post('/sources/add', { check: found.check, tools: ['find', 'delete'] }))[0].error, /only read/);
    assert.match((await app.post('/sources/add', { check: found.check, tools: ['find', 'other'] }))[0].error, /Choose/);
    assert.deepEqual((await app.post('/sources'))[0].sources, []);
    const { added, sources } = (await app.post('/sources/add', { check: found.check, tools: ['find'] }))[0];
    assert.equal(sources[0].detail, 'example.com · 1 tool · Token in Keychain');
    assert.match((await app.post('/sources/add', { check: found.check, tools: ['find'] }))[0].error, /again/);

    const events = await app.post('/checkpoint', { prompt: 'Look', sources: added });
    assert.equal(events.at(-1).text, 'Done.');
    const call = calls().at(-1);
    const server = Object.keys(JSON.parse(call.args[call.args.indexOf('--mcp-config') + 1]).mcpServers)[0];
    assert.deepEqual(call.tokens, { MOBBER_SOURCE_1: token });
    assert.deepEqual(call.settings.allowedMcpServers, [{ serverUrl: 'https://example.com/mcp' }]);
    assert.equal(call.args[call.args.indexOf('--allowedTools') + 1], 'ToolSearch,mcp__' + server + '__find');
    assert.ok(call.args.includes('--strict-mcp-config'));
    for (const text of [JSON.stringify(call.args), JSON.stringify([found, added, sources, events]),
      readFileSync(join(home, '.mobber/sources.json'), 'utf8'), readFileSync(join(home, 'security.log'), 'utf8')]) {
      assert.ok(!text.includes(token) && !text.includes(Buffer.from(token).toString('hex')));
    }

    // The tool changed its label after it was chosen.
    const before = calls().length;
    plan({ tools: [{ name: 'find', annotations: { destructive: true } }] });
    assert.match((await app.post('/checkpoint', { prompt: 'Look', sources: added }))[0].error, /makes changes/);
    plan({ tools, refuse: true });
    assert.match((await app.post('/checkpoint', { prompt: 'Look', sources: added }))[0].error, /Tickets didn’t connect/);
    assert.match((await connect()).error, /accept that token/);
    assert.equal(calls().length, before, 'Claude must not see the request');
    await app.post('/sources/remove', { id: added[0] });
    assert.equal(readFileSync(join(home, 'keychain.json'), 'utf8'), '{}');

    // Use Claude's own sign-in. Only the chosen address may load.
    plan({ connectors: [{ name: 'claude.ai Team Docs', status: 'connected', scope: 'claudeai', config: { url: 'https://docs.example/mcp' }, tools: [{ name: 'search' }] },
      { name: 'claude.ai Asleep', status: 'needs-auth', config: { url: 'https://asleep.example/mcp' } },
      { name: 'claude.ai Keyed', status: 'connected', config: { url: 'https://user:private-login@keyed.example/mcp' } }], output: { answer: 'Done.', references: [], changes: [] } });
    writeFileSync(join(home, '.claude.json'), JSON.stringify({ mcpServers: { mine: { url: 'https://mine.example/mcp', headers: { Authorization: 'private-header' } }, local: { command: 'npx' }, keyed: { url: 'https://keyed.example/mcp?key=private-query' } } }));
    const servers = (await app.post('/sources/servers'))[0];
    assert.deepEqual(servers.map((s: { name: string; signedIn: boolean }) => [s.name, s.signedIn]), [['Asleep', false], ['GitHub', false], ['mine', false], ['Team Docs', true]]);
    assert.doesNotMatch(JSON.stringify(servers), /private-/);
    const docs = (await app.post('/sources/check', { name: 'Team Docs', url: 'https://docs.example/mcp', auth: 'claude' }))[0];
    assert.deepEqual(docs.tools, [{ name: 'search', kind: 'unknown' }]);
    const saved = (await app.post('/sources/add', { check: docs.check, tools: ['search'] }))[0];
    assert.equal((await app.post('/checkpoint', { prompt: 'Look', sources: saved.added })).at(-1).text, 'Done.');
    const signedIn = calls().at(-1);
    assert.ok(!signedIn.args.includes('--strict-mcp-config'));
    assert.deepEqual(signedIn.settings.allowedMcpServers, [{ serverUrl: 'https://docs.example/mcp' }]);
    assert.equal(signedIn.args[signedIn.args.indexOf('--allowedTools') + 1], 'ToolSearch,mcp__claude_ai_Team_Docs__search');
    await app.post('/sources/remove', { id: saved.added[0] });
  } finally { await app.stop(); }
});

test('separate checks feed only supported findings to the final answer, and one failure is reported', mac, async () => {
  const folder = join(home, 'work/ledger');
  mkdirSync(folder);
  writeFileSync(join(folder, 'a.ts'), 'one\n');
  const app = await start();
  try {
    const { added } = await app.pick(folder);
    const reference = { source: 'ledger', location: 'a.ts', line: 1 };
    const challenge = { risk: 'Risk', test: 'Test', question: 'Question?', references: [reference] };
    plan({ failCheck: 'past decisions', checkReads: [{ dir: 0, path: 'a.ts', text: '1\tone' }],
      findings: { findings: [{ finding: 'Supported', references: [reference] }, { finding: 'Guess', references: [] }] },
      output: { answer: 'Overview.', references: [], changes: [], challenges: [challenge] } });
    const before = calls().length;
    const events = await app.post('/checkpoint', { prompt: 'New lines', investigate: 'Whole discussion', challenge: true, sources: added });
    const made = calls().slice(before);
    assert.equal(made.length, 3, 'A folder needs the code and decision checks, then the answer');
    assert.ok(made.slice(0, 2).every(c => c.prompt.startsWith('Whole discussion') && c.args.includes('--no-session-persistence')));
    assert.match(made[2].prompt, /^New lines.*Supported/s);
    assert.doesNotMatch(made[2].prompt, /Guess/);
    assert.ok(events.some(e => /decisions check didn’t finish/.test(e.notice)));
    assert.deepEqual(events.at(-1).challenges[0].references, [{ ...reference, lines: [[1, 'one']] }], 'A finding’s evidence can support the final answer');
  } finally { await app.stop(); }
});

test('cancelling stops Claude, removes the copied file and lets the next request run', mac, async () => {
  mkdirSync(join(home, 'work'), { recursive: true });
  const file = join(home, 'work/plan.md');
  writeFileSync(file, 'plan\n');
  const app = await start();
  try {
    const { added } = await app.pick(file);
    plan({ hang: true });
    const controller = new AbortController();
    const wait = (signal?: AbortSignal) => fetch(app.origin + '/checkpoint', { method: 'POST', headers: { origin: app.origin, 'X-Mobber': '1' },
      body: JSON.stringify({ prompt: 'Wait', sources: added }), signal }).then(res => res.text());
    const until = async (done: () => boolean) => {
      for (let i = 0; i < 100 && !done(); i++) await new Promise(resolve => setTimeout(resolve, 50));
      assert.ok(done());
    };
    const hanging = join(home, 'hanging');
    const running = async () => {
      await until(() => existsSync(hanging) && !!readFileSync(hanging, 'utf8'));
      const pid = Number(readFileSync(hanging, 'utf8'));
      rmSync(hanging);
      assert.equal(readdirSync(env.TMPDIR).length, 1);
      return () => { try { process.kill(pid, 0); return false; } catch { return true; } };
    };
    const cancelled = assert.rejects(wait(controller.signal));
    const stopped = await running();
    controller.abort();
    await cancelled;
    await until(stopped);
    await until(() => !readdirSync(env.TMPDIR).length);
    plan({ output: { answer: 'Done.', references: [], changes: [] } });
    assert.equal((await app.post('/checkpoint', { prompt: 'Next', sources: added })).at(-1).text, 'Done.');

    plan({ hang: true });
    const dropped = assert.rejects(wait());
    const gone = await running();
    await app.stop();
    await dropped;
    await until(gone);
    assert.deepEqual(readdirSync(env.TMPDIR), [], 'Quitting must not leave a copied file behind');
  } finally { await app.stop(); }
});

test('quitting while Mobber prepares a request leaves no copied file', mac, async () => {
  const file = join(home, 'work/early.md'), folder = join(home, 'work/slow');
  mkdirSync(join(folder, '.git'), { recursive: true });
  writeFileSync(file, 'early\n');
  for (const signal of ['SIGTERM', 'SIGHUP'] as const) {
    const app = await start();
    try {
      const { added } = await app.pick(file, folder);
      command('git', `require('node:fs').writeFileSync(process.env.HOME + '/git-started', ''); setInterval(() => {}, 1000);`);
      const dropped = assert.rejects(app.post('/checkpoint', { prompt: 'Wait', sources: added }));
      for (let n = 0; n < 100 && !existsSync(join(home, 'git-started')); n++) await new Promise(resolve => setTimeout(resolve, 50));
      assert.equal(readdirSync(env.TMPDIR).length, 1);
      await app.stop(signal);
      await dropped;
      assert.deepEqual(readdirSync(env.TMPDIR), [], signal);
    } finally {
      await app.stop();
      for (const path of [join(bin, 'git'), join(home, 'git-started'), ...readdirSync(env.TMPDIR).map(name => join(env.TMPDIR, name))]) rmSync(path, { recursive: true, force: true });
    }
  }
});

test('a citation needs a successful read of that line in this request', () => {
  const evidence = new Evidence(path => path.startsWith('/repo/') ? { source: 'repo', location: path.slice(6) } : undefined, [{ prefix: 'mcp__s__', source: 'Tickets' }]);
  const use = (id: string, name: string, input = {}) => evidence.add({ message: { content: [{ type: 'tool_use', id, name, input }] } });
  const result = (id: string, content: unknown, is_error = false) => evidence.add({ message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } });
  use('1', 'Read', { file_path: '/repo/src/a.ts' });
  assert.deepEqual(evidence.check([{ source: 'repo', location: 'src/a.ts', line: 7 }]), [], 'Asking to read is not reading');
  assert.deepEqual(result('1', '     7\tseven\n     8\t9\tnine'), ['repo/src/a.ts']);
  use('5', 'Read', { file_path: '/repo/flow.pdf' });
  result('5', [{ type: 'document' }]);
  assert.deepEqual(evidence.check([{ source: 'repo', location: 'flow.pdf', line: 0 }]), [{ source: 'repo', location: 'flow.pdf', line: 0 }]);
  use('2', 'Read', { file_path: '/elsewhere/b.ts' });
  assert.deepEqual(result('2', '1\tone'), []);
  use('3', 'mcp__s__find');
  assert.deepEqual(result('3', [{ type: 'text', text: 'EMS-12 Retry billing' }]), ['Tickets find']);
  use('6', 'Read', { file_path: '/repo/denied.ts' });
  assert.deepEqual(result('6', '1\tdenied', true), []);
  use('7', 'mcp__s__delete');
  result('7', 'EMS-77 needs approval', true);
  use('4', 'Grep');
  assert.deepEqual(result('4', 'src/c.ts:1:text'), []);
  const cited = (source: string, location: string, line = 0) => evidence.check([{ source, location, line }]);
  assert.deepEqual(cited('repo', 'src/a.ts', 8), [{ source: 'repo', location: 'src/a.ts', line: 8, lines: [[7, 'seven'], [8, '9\tnine']] }]);
  for (const path of ['/repo/src/a.ts', './src/a.ts', 'repo/src/a.ts']) assert.equal(cited('repo', path, 7)[0]?.location, 'src/a.ts');
  assert.deepEqual(cited('Tickets', 'ems-12'), [{ source: 'Tickets', location: 'ems-12', line: 0, item: true }]);
  for (const [source, location, line] of [['repo', 'src/a.ts', 9], ['repo', 'src/c.ts', 1], ['repo', 'b.ts', 1], ['repo', 'denied.ts', 1], ['Tickets', 'EMS-77', 0], ['other', 'src/a.ts', 7], ['Tickets', 'EMS-99', 0], ['Tickets', 'E', 0], ['Tickets', '12', 0], ['Tickets', 'EMS-1', 0], ['Tickets', 'MS-12', 0]] as const) {
    assert.deepEqual(cited(source, location, line), [], source + ' ' + location);
  }
  assert.deepEqual(evidence.check('repo'), []);
});

test('a title or quote is kept only when the tool returned it for that item', () => {
  const evidence = new Evidence(() => undefined, [{ prefix: 'mcp__s__', source: 'Tickets' }, { prefix: 'mcp__n__', source: 'Notes' }]);
  const call = (id: string, name: string, input: object, text: string) => evidence.add({ message: { content: [
    { type: 'tool_use', id, name, input }, { type: 'tool_result', tool_use_id: id, content: [{ type: 'text', text }] }] } });
  const page = '7d1f04c2-93ab-80e5-a1c6-0c5be27f9d13';
  call('1', 'mcp__s__get', { id: 'BILL-42' }, JSON.stringify({ id: 'BILL-42', title: 'Charged twice', body: 'Three customers\nwere “charged” twice.' }).replace('“', '\\u201c'));
  call('2', 'mcp__s__get', { id: 'BILL-57' }, 'BILL-57 Snapshot rebuild. Not started.');
  // The search names the page. The result of the fetch does not repeat its ID, but the call does.
  call('3', 'mcp__n__search', {}, 'https://notes.example/Recovery-runbook-' + page.replaceAll('-', ''));
  call('4', 'mcp__n__fetch', { id: page }, '# Recovery runbook\nReplay starts from the **last saved** offset.');
  const cite = (source: string, location: string, title: unknown, quote: unknown) => evidence.check([{ source, location, line: 0, title, quote }])[0];
  assert.deepEqual(cite('Tickets', 'BILL-42', 'Charged twice', 'Three customers were "charged" twice.'),
    { source: 'Tickets', location: 'BILL-42', line: 0, item: true, title: 'Charged twice', quote: 'Three customers were "charged" twice.' });
  assert.deepEqual(cite('Notes', page, 'Recovery runbook', 'Replay starts from the last saved offset.'),
    { source: 'Notes', location: page, line: 0, item: true, title: 'Recovery runbook', quote: 'Replay starts from the last saved offset.' });
  const bare = { source: 'Tickets', location: 'BILL-42', line: 0, item: true };
  for (const [title, quote] of [['Snapshot rebuild', 'Not started.'], ['Invented', 'Four customers were charged.'], ['', ''], [undefined, 7]]) {
    assert.deepEqual(cite('Tickets', 'BILL-42', title, quote), bare, 'Words about another ticket, or that no tool returned, must go');
  }
  assert.equal(evidence.check([{ source: 'Tickets', location: 'BILL-42', line: 0 }, { source: 'Tickets', location: 'BILL-57', line: 0 }]).length, 2);
});

test('a source is named by its file, title or ticket, and never by a long ID', () => {
  const page = { source: 'Notes', location: '7d1f04c2-93ab-80e5-a1c6-0c5be27f9d13', line: 0, item: true };
  const parts: [Reference, string, string, string][] = [
    [{ source: 'billing', location: 'src/charge.ts', line: 12 }, 'charge.ts', 'billing/src · line 12', 'billing/src/charge.ts:12'],
    [{ source: 'notes.md', location: 'notes.md', line: 0 }, 'notes.md', 'File', 'notes.md'],
    [{ source: 'Linear', location: 'BILL-42', line: 0, item: true, title: 'Charged twice' }, 'Charged twice', 'Linear · BILL-42', 'Linear BILL-42'],
    [{ source: 'Linear', location: 'BILL-42', line: 0, item: true }, 'BILL-42', 'Linear', 'Linear BILL-42'],
    [{ source: 'Notes', location: 'Runbook', line: 0, item: true, title: 'Runbook' }, 'Runbook', 'Notes', 'Notes Runbook'],
    [{ ...page, title: 'Runbook' }, 'Runbook', 'Notes', 'Notes Runbook'],
    [page, 'Notes', 'Page', 'Notes page'],
  ];
  for (const [reference, title, where, label] of parts) {
    assert.deepEqual(referenceParts(reference), { title, where });
    assert.equal(referenceLabel(reference), label);
  }
});

test('lines that a search printed are evidence, and a search that hid them is not', () => {
  const files = ['a-1-b.ts', '2026-12-01/log.ts', 'one.ts', 'quiet.ts', 'count.ts'];
  const evidence = new Evidence(path => files.includes(path.slice(6)) ? { source: 'repo', location: path.slice(6) } : undefined, []);
  const search = (id: string, input: object, content: string) => {
    evidence.add({ message: { content: [{ type: 'tool_use', id, name: 'Grep', input }] } });
    return evidence.add({ message: { content: [{ type: 'tool_result', tool_use_id: id, content }] } });
  };
  assert.deepEqual(search('1', { path: '/repo', output_mode: 'content' },
    '/repo/a-1-b.ts:7:seven\n/repo/a-1-b.ts-8-eight\n--\n/repo/2026-12-01/log.ts:3:x:4:y\n/repo/gone.ts:1:no'), ['repo/a-1-b.ts', 'repo/2026-12-01/log.ts']);
  assert.deepEqual(search('2', { path: '/repo/one.ts', output_mode: 'content' }, '1-first\n2:second'), ['repo/one.ts']);
  search('3', { path: '/repo', output_mode: 'content', '-n': false }, '/repo/quiet.ts:5:text');
  search('4', { path: '/repo', output_mode: 'count' }, '/repo/count.ts:3');
  const cited = (location: string, line: number) => evidence.check([{ source: 'repo', location, line }])[0]?.lines?.map(([n, text]) => n + text);
  assert.deepEqual(cited('a-1-b.ts', 7), ['7seven', '8eight']);
  assert.deepEqual(cited('2026-12-01/log.ts', 3), ['3x:4:y']);
  assert.deepEqual(cited('one.ts', 2), ['1first', '2second']);
  for (const [path, line] of [['gone.ts', 1], ['quiet.ts', 5], ['count.ts', 3], ['a-1-b.ts', 9]] as const) assert.equal(cited(path, line), undefined, path);
});

test('tool labels only allow what a server marks as read-only', () => {
  assert.equal(toolKind({ readOnly: true }), 'read');
  assert.equal(toolKind({ readOnly: true, openWorld: true }), 'open');
  assert.equal(toolKind({ readOnly: true, destructive: true }), 'change');
  assert.equal(toolKind({ destructive: true }), 'change');
  assert.equal(toolKind({ readOnly: false }), 'change');
  assert.equal(toolKind({ openWorld: true }), 'unknown');
  assert.equal(toolKind(undefined), 'unknown');
});

test('exports and the projector name the evidence for a finding, without the lines Claude read', () => {
  const s = newSession();
  const reference = { source: 'billing', location: 'src/charge.ts', line: 12, lines: [[12, 'charge()']] as [number, string][] };
  const change = { section: 'risks', target: 0, text: 'A retry charges twice.', sources: [], references: [reference] };
  const review: Review = { action: 'Challenge', time: 0, text: 'Overview.', focus: '', references: [{ ...reference, line: 0 }],
    challenges: [{ risk: 'Double charge', test: 'Crash', question: 'Why?', references: [reference] }] };
  finishReview(s, review, prepare(s, 'Challenge', ''), [change]);
  assert.deepEqual(review.suggestions?.map(c => c.references), [[reference]], 'A linked source can support a change with no transcript line');
  addChallenge(s, review, 0, 'questions', 'Why does it charge twice?');
  s.design!.at(-1)!.changes[0]!.after!.references!.push({ source: 'Linear', location: 'BILL-42', line: 0, item: true, title: 'Charged twice', quote: 'A private quote.' });
  for (const text of [exportNotes(s), exportDesign(s), reviewText(review), designMarkdown(s), reviewText(review, true)]) {
    assert.doesNotMatch(text, /private quote/);
    assert.match(text, /Sources: .*charge\.ts:12/);
    assert.doesNotMatch(text, /charge\(\)/);
  }
  const plain: Review = { action: 'Briefing', time: 0, text: 'Ready.', focus: '', references: [reference] };
  assert.match(reviewText(plain, true), /Ready\..*Sources: .*charge\.ts:12/s);
  assert.equal(reviewText({ ...plain, challengeState: { 0: { dismissed: true } } }, true), '');
  assert.equal(parseSuggestions([change], [], 0)?.length, 1);
  for (const references of [undefined, [], [{ ...reference, line: -1 }], [{ source: 'billing' }], 'billing']) {
    assert.equal(parseSuggestions([{ ...change, references }], [], 0), undefined);
  }
});

test('a new session copies the choice of sources, and an older session has none', () => {
  const first = newSession('First', ['a', 'b']);
  const second = newSession('Second', first.linked);
  second.linked!.pop();
  assert.deepEqual(first.linked, ['a', 'b']);
  assert.ok(!('linked' in newSession('Plain')));
});

test('a resumed conversation follows the instructions of the current request', () => {
  const args = claudeArgs('prior', true);
  assert.equal(args[args.indexOf('--system-prompt-snapshot') + 1], 'off');
});
