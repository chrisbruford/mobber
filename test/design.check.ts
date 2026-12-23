import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { promisify } from 'node:util';
import { preview } from 'vite';

const cli = promisify(execFile);
const record = process.argv.includes('--record');
const shots = process.argv.includes('--screenshots');
const out = resolve('.mobber/tour');
const session = (await cli('agent-browser', ['session', 'id', '--scope', 'worktree', '--prefix', 'mobber-tour-' + process.pid])).stdout.trim();
async function browser(...args: string[]) {
  const result = await cli('agent-browser', ['--session', session, ...args], { timeout: 30000 });
  return result.stdout;
}
async function click(name: string) {
  await browser('find', 'role', 'button', 'click', '--name', name);
}
async function scene(name: string) {
  if (shots) await browser('screenshot', resolve(out, name + '.png'));
  if (record) await pause(2600);
}

async function checkExampleLayout(layout: string) {
  await browser('wait', '--fn', `document.querySelector('.board')?.dataset.layout === '${layout}'`);
  const counts = await browser('eval', `[...document.querySelectorAll('.board-notes ul')].map(list => list.children.length)`);
  assert.deepEqual(JSON.parse(counts), [5, 5, 5]);
  assert.equal((await browser('eval', `[...document.querySelectorAll('.proposal, .board-notes ul')]
    .every(el => el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth) &&
    document.querySelector('.discussing').getBoundingClientRect().bottom <= innerHeight + 1`)).trim(), 'true',
    `${layout} should fit the flow, all 15 highlights and the topic at 1280 × 720`);
}

async function resizeProposal(split: boolean) {
  const divider = '.board-divider';
  const rect = JSON.parse(await browser('eval', 'document.querySelector(".board-divider").getBoundingClientRect().toJSON()'));
  const x = rect.x + rect.width / 2, y = rect.y + rect.height / 2;
  await browser('mouse', 'move', String(x), String(y));
  await browser('mouse', 'down', 'left');
  await browser('mouse', 'move', String(x + (split ? 200 : 0)), String(y + (split ? 0 : 200)));
  await browser('mouse', 'up', 'left');
  assert.equal((await browser('get', 'attr', divider, 'aria-valuenow')).trim(), '65');
  await browser('focus', divider);
  await browser('press', split ? 'ArrowLeft' : 'ArrowUp');
  assert.equal((await browser('get', 'attr', divider, 'aria-valuenow')).trim(), '63');
  const ratio = split
    ? 'document.querySelector(".proposal").clientWidth / document.querySelector(".board").clientWidth'
    : 'document.querySelector(".proposal").clientHeight / document.querySelector(".discussing").offsetTop';
  assert.equal((await browser('eval', `Math.round(100 * ${ratio})`)).trim(), '63');
  await browser('tab', 't2');
  await browser('wait', '--fn', `Math.round(100 * ${ratio}) === 63`);
  assert.equal((await browser('get', 'count', divider)).trim(), '0');
  await browser('tab', 't1');
}

const requests: string[] = [];
let setupAttempts = 0;
const checks: string[] = [];
const correctionRequests: {path?:string; model:unknown}[] = [];
let claudeModels = ['claude-sonnet-5-5','claude-haiku-5-5','claude-fable-5-2'];
let stops = 0;
let localState = 'ready';
let lateCheck = Promise.withResolvers<void>();
let captures = 0;
const finishClip = Promise.withResolvers<void>();
const clips: string[] = [];
const prompts: { prompt: string; model?:string; session?: string; challenge?: boolean }[] = [];
const id = crypto.randomUUID();
const first = {
  text: 'Consumers miss updates during outages. The team is exploring event replay. Duplicate notifications remain a risk.',
  changes: [
    { section: 'problem', target: 0, text: 'Consumers miss updates.', sources: [1] },
    { section: 'architecture', target: 0, text: 'Replay up to 30 days of events from the last offset.', sources: [2] },
    { section: 'questions', target: 0, text: 'How can we prevent duplicate notifications?', sources: [3] },
  ],
};
const second = {
  text: 'A seven-day limit rules out the original retention window. How will we recover after a longer outage?',
  changes: [
    { section: 'constraints', target: 0, text: 'Keep events for at most seven days.', sources: [4] },
    { section: 'architecture', target: 2, text: 'Replay seven days of events. Use a snapshot for longer outages.', sources: [2, 4] },
  ],
};
const exploration = {
  text: 'An outbox can help avoid lost updates.',
  changes: [{ section: 'architecture', target: 2, text: 'Account service -> Outbox -> Event bus -> Billing, CRM', sources: [1] }],
};
const challenge = {
  text: 'Replay has three failure modes worth testing.', changes: [],
  challenges: [
    { risk: 'A retry can charge a customer twice.', question: 'How does Billing recognise a retry?', test: 'Crash after charging but before saving the offset.' },
    { risk: 'An offline consumer can miss a whole month.', question: 'Who can rebuild a consumer after 30 days?', test: 'Take Billing offline for 31 days.' },
    { risk: 'Older events may use a retired schema.', question: 'Can we still read last month’s events?', test: 'Replay a fixture from the previous release.' },
  ],
};
// The library belongs to the server. The page only sees names, never paths or tokens.
const library = [{ id: '10000000-0000-4000-8000-000000000001', kind: 'folder', name: 'billing-service', detail: '~/repos/billing-service' }];
const linear = { id: '10000000-0000-4000-8000-000000000002', kind: 'mcp', name: 'Linear', detail: 'mcp.linear.app · 2 tools · Token in Keychain' };
let librarySaved: object[] = [];
const sourceRequests: { path: string; body: any }[] = [];
const linkedRequests: any[] = [];
const release = Promise.withResolvers<void>();
const code = { source: 'billing-service', location: 'src/charge.ts', line: 12, lines: [[11, 'async function charge(event) {'], [12, '  await payments.create(event.amount);'], [13, '  await saveOffset(event.id);']] };
const ticket = { source: 'Linear', location: 'BILL-42', line: 0, item: true, title: 'Customers charged twice after the March outage', quote: 'Three customers were charged twice when the consumer restarted.' };
const page = { source: 'Notion', location: '7d1f04c2-93ab-80e5-a1c6-0c5be27f9d13', line: 0, item: true };
// Serve a separate build. This process has no connection to the speech worker or Claude.
const server = await preview({
  configFile: false, build: { outDir: '.mobber/ui' }, preview: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'sample-discussion', configurePreviewServer({ middlewares }) {
    middlewares.use((req, _res, next) => {
      if (req.method === 'POST' || req.url === '/speakers') requests.push(req.url!);
      next();
    });
    middlewares.use('/setup', (req,res) => {
      if (req.url === '/speech' && ++setupAttempts === 1) {
        return res.end(JSON.stringify({supported:true,installed:true,progress:'Preparing sample files'}));
      }
      res.end(JSON.stringify({ supported:true, installed:true, ready:setupAttempts > 1, failed:setupAttempts === 1 }));
    });
    middlewares.use('/models/local', (_req,res) => res.end(JSON.stringify(setupAttempts ? ['qwen3.5:9b','qwen3.5:4b','team/reader:7b'] : [])));
    middlewares.use('/models/claude', (_req,res) => {
      if (claudeModels.includes('claude-haiku-5-5')) res.setHeader('X-Default-Model','claude-haiku-5-5');
      res.end(JSON.stringify(claudeModels));
    });
    middlewares.use('/corrections/stop', (_req,res) => { stops++; res.end('{}'); });
    middlewares.use('/corrections', async (req,res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      checks.push(body);
      correctionRequests.push({path:req.url,model:req.headers['x-model']});
      if (localState === 'wait') await lateCheck.promise;
      const length = JSON.parse(body).lines.length;
      const proposal = length === 4 ? {line:4,from:'cash',to:'cache',source:null} :
        length === 3 ? {line:3,from:'cue',to:'queue',source:0} : {line:1,from:'cue',to:'queue',source:2};
      res.end(JSON.stringify(localState === 'ready' || localState === 'wait'
        ? {state:'ready', proposals:[proposal], ms:1250} : {state:localState}));
    });
    middlewares.use('/speakers', async (req, res) => {
      if (req.method === 'GET') return res.end('[]');
      for await (const _ of req) { /* drain the introduction */ }
      clips.push('intro ' + req.headers['x-source']);
      const introduced = req.headers['x-speaker'];
      res.end(JSON.stringify({ introduced, active: [introduced] }));
    });
    middlewares.use('/system-audio', (_req, res) => {
      if (++captures === 1) {
        res.statusCode = 503;
        return res.end('{"error":"System audio is unavailable."}');
      }
      const frame = Buffer.from(new Float32Array(1600).fill(0.1).buffer);
      if (captures === 3) {
        // Hold the first batch while a second queues, then keep the silent stream open.
        const batch = Buffer.concat([frame, frame, frame, Buffer.alloc(97 * frame.length)]);
        res.write(Buffer.concat([batch, batch]));
        const quiet = setInterval(() => res.write(Buffer.alloc(frame.length)), 100);
        res.on('close', () => clearInterval(quiet));
        return;
      }
      if (captures === 4) return res.end(Buffer.concat(Array(100).fill(frame)));
      const interval = setInterval(() => res.write(frame), 100);
      res.on('close', () => clearInterval(interval));
    });
    middlewares.use('/speech', async (req, res) => {
      for await (const _ of req) { /* drain the clip */ }
      const source = String(req.headers['x-source']);
      clips.push(source);
      if (captures === 3) await finishClip.promise;
      const turn = source === 'call' ? { text: 'Remote first.', start: 0.1 } : { text: 'Local second.', start: 0.2 };
      res.end(JSON.stringify({ turns: [{ ...turn, speaker: 'voice-' + clips.length }], engine: 'Cohere 2B + Nemotron', residentBytes: 4 * 2 ** 30 }));
    });
    middlewares.use('/sources', async (req, res) => {
      let text = '';
      for await (const chunk of req) text += chunk;
      const body = text ? JSON.parse(text) : {};
      sourceRequests.push({ path: req.url!, body });
      if (req.url === '/servers') return res.end(JSON.stringify([
        { name: 'GitHub', url: 'https://api.githubcopilot.com/mcp/', connector: false, signedIn: false },
        { name: 'Linear', url: 'https://mcp.linear.app/mcp', connector: true, signedIn: true },
        { name: 'Team Docs', url: 'https://docs.example/mcp', connector: true, signedIn: true }]));
      if (req.url === '/check') {
        if (body.token === 'wrong') { res.statusCode = 400; return res.end('{"error":"The server didn’t accept that token."}'); }
        return res.end(JSON.stringify({ check: 'check-1', tools: [{ name: 'list_issues', kind: 'read' }, { name: 'get_issue', kind: 'read' },
          { name: 'open_link', kind: 'open' }, { name: 'summarise', kind: 'unknown' }, { name: 'delete_issue', kind: 'change' }] }));
      }
      let added: string[] = [];
      if (req.url === '/pick') { librarySaved = [...librarySaved, ...library]; added = [library[0]!.id]; }
      if (req.url === '/add') { librarySaved = [...librarySaved, linear]; added = [linear.id]; }
      if (req.url === '/remove') librarySaved = librarySaved.filter(s => (s as typeof linear).id !== body.id);
      res.end(JSON.stringify({ added, sources: librarySaved }));
    });
    middlewares.use('/checkpoint', async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      const linked = JSON.parse(body);
      if (linked.sources) {
        linkedRequests.push(linked);
        res.write(JSON.stringify({ notice: 'old-notes is missing, so Claude didn’t read it.' }) + '\n');
        res.write(JSON.stringify({ opened: 'billing-service/src/charge.ts' }) + '\n');
        await release.promise;
        return res.end(JSON.stringify(linked.challenge ? { session: id, text: 'One failure mode worth testing.', references: [page], unverified: 1,
          challenges: [{ ...challenge.challenges[0], detail: 'Billing charges before it saves its offset.', references: [code, ticket] }], changes: [
            { section: 'risks', target: 0, text: 'A retry can charge twice.', sources: [1], references: [code] }] } :
          { session: id, text: 'Billing saves its offset after it charges.', references: [code], changes: [] }) + '\n');
      }
      prompts.push(JSON.parse(body));
      if (prompts.length === 3) return res.end('{"delta":"Partial answer"}\n');
      const reply = prompts.length === 1 || prompts.length === 6 ? first : prompts.length === 5 ? exploration :
        prompts.length === 7 ? challenge : second;
      res.end(JSON.stringify({ ...reply, session: id }) + '\n');
    });
  } }],
});

try {
  if (record || shots) await mkdir(out, { recursive: true });
  await browser('open', server.resolvedUrls!.local[0]!);
  await browser('set', 'viewport', '1360', '860');
  await browser('wait', '--text', 'Take the tour');
  if (!record) {
    await scene('00-welcome');
    const saved = await browser('eval', 'localStorage.getItem("mobber.sessions.v1")');
    async function tourCue(selector: string, animation = 'tour-pulse') {
      const result = await browser('eval', `(() => {
        const targets = [...document.querySelectorAll('button, textarea, .desk')]
          .filter(el => getComputedStyle(el).getPropertyValue('--tour-ring') &&
            !getComputedStyle(el.parentElement).getPropertyValue('--tour-ring'));
        if (targets.length !== 1 || !targets[0].matches('${selector}')) return false;
        const style = getComputedStyle(targets[0]);
        return style.boxShadow !== 'none' && style.animationName === '${animation}';
      })()`);
      assert.equal(result.trim(), 'true', 'Only the next tour action should be highlighted: ' + selector);
    }
    await click('Take the tour');
    await tourCue('.tour .primary');
    await click('Next');
    await tourCue('.bar .dark');
    await click('Share live board');
    await browser('tab', 't2');
    await browser('wait', '--text', 'Event bus');
    await browser('tab', 't1');
    await tourCue('.proposal button');
    const stillPulsing = await browser('eval', `(() => {
      const button = document.querySelector('.proposal button');
      const [pulse] = button.getAnimations();
      if (!pulse) return false;
      pulse.currentTime = 12000;
      const shadow = getComputedStyle(button).boxShadow;
      pulse.currentTime += 500;
      return getComputedStyle(button).boxShadow !== shadow;
    })()`);
    assert.equal(stillPulsing.trim(), 'true', 'Edit flow should still pulse after time spent looking at the projector');
    await scene('00-edit-flow');
    await click('Edit flow');
    await tourCue('dialog[open] textarea');
    await browser('fill', 'dialog[open] textarea', 'Account service -> Event bus -> Billing, CRM, Reporting');
    await tourCue('dialog[open] .primary');
    await click('Save changes');
    await tourCue('.tour .primary');
    await browser('set', 'viewport', '1280', '720');
    await click('Play discussion');
    await tourCue('.desk');
    const spoken = async () => JSON.parse(await browser('eval',
      '[...document.querySelectorAll(".turn .words p")].slice(3).map(p => p.textContent)'));
    assert.equal((await browser('get', 'count', '.desk-actions .primary:disabled')).trim(), '1');
    await browser('wait', '--text', 'The event bus retains');
    const [partial] = await spoken();
    assert.match(partial, /^The event bus retains/);
    assert.doesNotMatch(partial, /Billing/);
    await browser('set', 'media', 'light', 'reduced-motion');
    await tourCue('.desk', 'none');
    await browser('set', 'media', 'light');
    await scene('00-discussion');
    await browser('wait', '--text', 'What if Billing');
    await tourCue('.desk');
    assert.equal((await browser('eval', `document.querySelector(".turn:last-child p").getBoundingClientRect().bottom <=
      document.querySelector(".feed").getBoundingClientRect().bottom`)).trim(), 'true', 'New speech should stay visible');
    assert.doesNotMatch(await browser('eval', 'localStorage.getItem("mobber.room")'), /The event bus retains|What if Billing/);
    await browser('wait', '--text', 'offline for longer than a week');
    assert.deepEqual(await spoken(), ['The event bus retains seven days of updates. Billing can replay the last three.', 'What if Billing is offline for longer than a week?']);
    await tourCue('.desk-actions .primary');
    await browser('set', 'viewport', '1360', '860');
    await scene('00-tour');
    await click('Sample checkpoint');
    await tourCue('.review-link');
    assert.match(await browser('get', 'text', '.tour'), /Sources/, 'The tour points to the evidence');
    await click('Review 1 design change');
    assert.match(await browser('get', 'text', 'dialog[open]'), /Sources \(3\)/);
    assert.doesNotMatch(await browser('get', 'text', 'dialog[open]'), /retentionDays/, 'Sources start closed');
    await browser('click', 'dialog[open] .sources summary');
    assert.match(await browser('get', 'text', 'dialog[open]'), /Transcript #4.*retention\.ts\s+event-bus\/src · line 3.*retentionDays: 7.*Linear · BILL-42\s+“Billing was offline/s);
    await tourCue('dialog[open] .primary');
    await scene('00-tour-sources');
    await click('Apply 1 change');
    await browser('wait', '--text', 'Record a decision');
    await tourCue('.notes-decisions button');
    await browser('click', '.notes-decisions button');
    await tourCue('dialog[open] textarea');
    await browser('fill','dialog[open] textarea','Keep events for seven days');
    await tourCue('dialog[open] .primary');
    await click('Approve decision');
    await browser('wait','--text','Finish tour');
    await tourCue('.bar [aria-label="Export Markdown"]');
    await browser('set','media','light','reduced-motion');
    await tourCue('.bar [aria-label="Export Markdown"]', 'none');
    await browser('set','media','light');
    assert.match(await browser('get','text','.board'),/Keep events for seven days/);
    assert.equal(await browser('eval','localStorage.getItem("mobber.sessions.v1")'),saved);
    assert.deepEqual(requests, [], 'the tour must never contact speech, providers or setup');
    await click('Finish tour');
  } else await click('Skip tour and start a session');
  await browser('wait', '--text', 'Try a sample discussion');
  await browser('set', 'viewport', '1280', '720');
  await click('Set up recording');
  await browser('wait', '--fn', `document.querySelector('dialog[open]')?.innerText.includes('Pending') &&
    !document.querySelector('dialog[open]').innerText.includes('Checking')`);
  const setupLabels = async () => JSON.parse(await browser('eval',
    '[...document.querySelectorAll(".setup-status")].map(el => el.textContent.trim())'));
  assert.deepEqual(await setupLabels(), ['Ready','Pending','Not tested','Ready','No models']);
  assert.equal(setupAttempts,0);
  await scene('00-setup');
  await click('Download speech models');
  await browser('wait','--text','Preparing sample files');
  assert.equal((await setupLabels())[1], 'Preparing');
  await browser('press','Escape');
  await click('Setup');
  await browser('wait','--text','Setup failed');
  assert.equal((await setupLabels())[1], 'Needs attention');
  assert.equal((await browser('eval', 'document.querySelector("dialog[open]").scrollHeight <= document.querySelector("dialog[open]").clientHeight')).trim(), 'true',
    'Setup should still show the footer after a failed download at 1280 × 720');
  await scene('00-setup-error');
  assert.deepEqual(clips, []);
  await click('Retry download');
  await browser('wait','--text','Cohere and Nemotron ready');
  await browser('eval', 'navigator.mediaDevices.getUserMedia = async () => { throw Error("Permission denied") }');
  await click('Test microphone access');
  assert.equal((await setupLabels())[2], 'Needs attention');
  await browser('eval', `navigator.mediaDevices.getUserMedia = async () => ({
    getTracks: () => [{stop() { window.released = true; }}]
  })`);
  await click('Test microphone access');
  assert.equal((await browser('eval','window.released')).trim(), 'true');
  assert.deepEqual(await setupLabels(), ['Ready','Ready','Allowed','Ready','Ready']);
  assert.equal((await browser('get','count','.setup-status .lucide-circle-check')).trim(),'5');
  await scene('00-setup-ready');
  await browser('press','Escape');
  await browser('set', 'viewport', '1360', '860');
  await browser('wait','--text','Start recording');
  if (record) await browser('record', 'start', resolve(out, 'design.mp4'), '--cursor');
  await click('Try a sample discussion');
  assert.match(await browser('get','text','.local-strip select'),/team\/reader:7b/);
  assert.equal((await browser('get','text','.local-strip option[value="claude-fable-5-2"]')).trim(),'Fable 5.2');
  await scene('01-discussion');
  await click('Checkpoint');
  assert.equal((await browser('get','text','.model-choice option:checked')).trim(),'Default (Haiku)');
  assert.match(await browser('get','text','.model-choice select'),/Fable 5.2/);
  assert.doesNotMatch(await browser('get','text','.model-choice select'),/reader/);
  await browser('select','.model-choice select','claude-sonnet-5-5');
  await click('Send to Claude');
  await browser('wait', '--text', 'Review 3 design changes');
  assert.equal(prompts[0]?.model,'claude-sonnet-5-5');
  assert.match(prompts[0]!.prompt, /what changed since the last checkpoint/);
  if (record) await pause(1600);
  await click('Review 3 design changes');
  await browser('click', '.change:first-child summary');
  assert.match(await browser('get', 'text', 'dialog[open]'), /Asha/);
  await scene('02-sources');
  await click('Edit Problem change 1');
  assert.equal((await browser('eval', 'document.activeElement.tagName')).trim(), '"TEXTAREA"');
  await browser('fill', 'dialog[open] textarea', 'Recover missed account updates after an outage.');
  await browser('click', '.change:last-child input');
  if (record) await pause(1800);
  await click('Close review');
  await browser('reload');
  await browser('wait', '--text', 'Design');
  await click('Design 3 pending changes');
  await click('Review 3 proposed changes');
  if (record) await pause(1200);
  await click('Apply 2 changes');
  const original = await browser('get', 'text', '.document');
  assert.match(original, /Recover missed account updates/);
  assert.doesNotMatch(original, /duplicate notifications/);
  await scene('03-design');
  await click('Transcript');
  await browser('fill', '.compose textarea', 'Only keep seven days of events. Use snapshots for longer outages.');
  if (record) await pause(1400);
  await click('Add note');
  if (!record && !shots) await browser('set','viewport','1024','768');
  await click('Ask Claude');
  assert.equal((await browser('eval','document.querySelector(".task-content").scrollHeight <= document.querySelector(".task-content").clientHeight')).trim(),'true');
  if (!record && !shots) await browser('set','viewport','1360','860');
  assert.equal((await browser('get','text','.model-choice option:checked')).trim(),'Default (Haiku)');
  await browser('select','.model-choice select','claude-haiku-5-5');
  await click('Challenge');
  if (record) await pause(1000);
  await click('Send to Claude');
  await browser('wait', '--text', 'Review 2 design changes');
  assert.equal(prompts.length, 2);
  assert.equal((await browser('get', 'text', '.challenge .markdown')).trim(), second.text);
  assert.equal(prompts[1]?.session, id);
  assert.equal(prompts[1]?.model,'claude-haiku-5-5');
  assert.match(prompts[1]!.prompt, /Recover missed account updates/);
  assert.match(prompts[1]!.prompt, /#4 .*Only keep seven/);
  assert.doesNotMatch(prompts[1]!.prompt, /#1 |duplicate notifications/);
  if (record) await pause(1500);
  await click('Review 2 design changes');
  assert.match(await browser('get', 'text', 'dialog[open] del'), /30 days/);
  await scene('04-revision');
  await click('Apply 2 changes');
  assert.match(await browser('get', 'text', '.document'), /at most seven days/);
  await scene('05-updated');
  if (record) await browser('record', 'stop');
  await click('Design version history');
  await click('Restore v1');
  await click('Restore version');
  assert.match(await browser('get', 'text', '.document'), /30 days/);
  if (!record && !shots) {
    const savedModels = claudeModels;
    claudeModels = ['claude-fable-5-2'];
    await browser('reload');
    await browser('wait','--text','Checkpoint');
    await click('Checkpoint');
    await browser('wait','--fn','document.querySelector(".model-choice option:checked")?.textContent.includes("Unavailable")');
    assert.match(await browser('get','text','.model-choice option:checked'),/Sonnet 5.5/);
    assert.equal((await browser('get','text','.model-choice option:first-child')).trim(),'Default');
    assert.equal((await browser('is','enabled','.model-choice .send')).trim(),'false');
    claudeModels = savedModels;
    await browser('reload');
    await browser('wait','--text','Transcript');
  }
  await click('Transcript');
  await browser('fill', '.compose textarea', 'Recovery must take less than an hour.');
  await click('Add note');
  await click('Checkpoint');
  await click('Send to Claude');
  await browser('wait', '--text', 'Connection lost');
  await click('Send to Claude');
  await browser('wait', '--text', 'Review 2 design changes');
  assert.match(prompts[2]!.prompt, /#5 .*Recovery must/);
  assert.deepEqual(prompts[3], prompts[2]);
  assert.equal(prompts[3]?.model,'claude-sonnet-5-5');
  await click('Review 2 design changes');
  await click('Discard all');
  await browser('click', 'dialog[open] .danger');
  await browser('wait', '--text', 'Design changes discarded');
  await click('Design');
  assert.match(await browser('get', 'text', '.document'), /30 days/);
  await click('Switch or start a session');
  await click('New session');
  await click('Design');
  assert.doesNotMatch(await browser('get', 'text', '.document'), /30 days/);
  await click('Open example board');
  await click('Share live board');
  await browser('tab', 't2');
  await browser('set', 'viewport', '1280', '720');
  await browser('wait', '--text', 'Event bus');
  assert.match(await browser('get', 'text', '.board'), /How does Billing recover/);
  assert.doesNotMatch(await browser('get', 'text', 'body'), /Asha|Tom|Mina|Start recording|Geeks|Speech diagnostics/);
  assert.equal((await browser('eval', 'document.querySelectorAll("button, input, textarea").length')).trim(), '0');
  await scene('06-projector');
  await browser('tab', 't1');
  await browser('set', 'viewport', '1280', '720');
  for (const layout of ['Split', 'Grid', 'Columns']) {
    await click(layout + ' layout');
    await checkExampleLayout(layout);
    await scene('06-operator-' + layout);
    await browser('tab', 't2');
    await checkExampleLayout(layout);
    await scene('06-projector-' + layout);
    await browser('tab', 't1');
    if (layout === 'Grid') assert.equal((await browser('get', 'count', '.board-divider')).trim(), '0');
    else await resizeProposal(layout === 'Split');
  }
  await browser('press', 'Home');
  assert.equal((await browser('get', 'attr', '.board-divider', 'aria-valuenow')).trim(), '30');
  await click('Split layout');
  assert.equal((await browser('get', 'attr', '.board-divider', 'aria-valuenow')).trim(), '63');
  await click('Edit discussion topic');
  await browser('fill', 'dialog[open] textarea', 'Private draft');
  assert.doesNotMatch(await browser('eval', 'localStorage.getItem("mobber.room")'), /Private draft/);
  await browser('fill', 'dialog[open] textarea', 'Where should the outbox live?');
  await click('Set topic');
  await click('Edit flow');
  await browser('fill', 'dialog[open] textarea', 'Account service -> Outbox -> Event bus -> Billing, CRM, Reporting');
  assert.match(await browser('get', 'text', 'dialog[open] .flow'), /Reporting/);
  assert.equal((await browser('eval', 'document.querySelector("dialog[open] .primary").getBoundingClientRect().bottom <= document.querySelector("dialog[open]").getBoundingClientRect().bottom')).trim(), 'true');
  await click('Save changes');
  await browser('tab', 't2');
  await browser('wait', '--text', 'Reporting');
  assert.match(await browser('get', 'text', '.board'), /Where should the outbox live/);
  assert.equal((await browser('eval', 'document.querySelector(".discussing").getBoundingClientRect().bottom <= innerHeight + 1')).trim(), 'true');
  await browser('tab', 't1');
  await click('Ask Claude');
  await browser('fill', '.task textarea', 'What about an outbox?');
  await click('Close request');
  await click('Checkpoint');
  assert.equal((await browser('get', 'value', '.task textarea')).trim(), '');
  await click('Close request');
  await click('Ask Claude');
  assert.equal((await browser('get', 'value', '.task textarea')).trim(), 'What about an outbox?');
  await click('Send to Claude');
  await browser('wait', '--text', 'Show on projector');
  assert.equal(prompts[4]?.model,undefined);
  assert.match(prompts[4]!.prompt, /Where should the outbox live/);
  assert.match(prompts[4]!.prompt, /What about an outbox/);
  assert.doesNotMatch(await browser('eval', 'localStorage.getItem("mobber.room")'), /lost updates|What about an outbox/);
  await click('Review 1 design change');
  assert.match(await browser('get', 'text', 'dialog[open] .flow'), /Outbox/);
  assert.doesNotMatch(await browser('get', 'text', 'dialog[open] .flow'), /Reporting/);
  await click('Close review');
  await click('Show on projector');
  await browser('tab', 't2');
  await browser('wait', '--text', 'lost updates');
  await browser('tab', 't1');
  await click('Show board');
  await browser('tab', 't2');
  await browser('wait', '--text', 'Reporting');
  await browser('tab', 't1');
  await click('Clear screen');
  await browser('tab', 't2');
  await browser('wait', '--text', 'Ready for discussion');
  assert.doesNotMatch(await browser('get', 'text', 'body'), /Billing|Reporting/);
  await browser('tab', 't1');
  await click('Share live board');
  await click('Switch or start a session');
  await click('New session');
  await browser('tab', 't2');
  await browser('wait', '--text', 'Ready for discussion');
  assert.doesNotMatch(await browser('get', 'text', 'body'), /Untitled|Billing|Reporting/);
  await browser('tab', 't1');
  if (!record) {
    // Start with a saved draft, then ask for a challenge with no new speech.
    await click('Try a sample discussion');
    await click('Checkpoint');
    await click('Send to Claude');
    await browser('wait', '--text', 'Review 3 design changes');
    await click('Review 3 design changes');
    await click('Apply 3 changes');
    await click('Ask Claude');
    await click('Challenge');
    assert.match(await browser('get', 'text', '.metadata'), /Continuing this conversation.*0 new or edited/s);
    await scene('07-request');
    await click('Advanced context');
    await scene('08-context');
    await browser('click', 'dialog[open] input[value="all"]');
    await click('Done');
    await click('Preview text (3)');
    assert.match(await browser('get', 'text', 'dialog[open] pre'), /#1 .*We need each consumer/);
    await browser('press', 'Escape');
    await click('Advanced context');
    await browser('click', 'dialog[open] input[value="design"]');
    await click('Done');
    await click('Preview text (0)');
    assert.doesNotMatch(await browser('get', 'text', 'dialog[open] pre'), /#1 /);
    await browser('press', 'Escape');
    await click('Close request');
    await click('Ask Claude');
    await click('Challenge');
    await click('Send to Claude');
    await browser('wait', '--text', 'Saved in History');
    assert.equal(prompts[6]?.challenge, true);
    assert.equal(prompts[6]?.session, id);
    assert.doesNotMatch(prompts[6]!.prompt, /#1 /);
    assert.equal((await browser('get', 'count', '.challenge')).trim(), '3');
    await scene('09-challenges');
    await click('Close response');
    await browser('wait', '--text', 'Challenge saved in History');
    await click('Reopen');
    await browser('wait', '.challenge');
    await click('Share live board');
    await browser('click', '.challenge:first-of-type .destinations button:first-child');
    await browser('wait', 'dialog[open] textarea');
    assert.match(await browser('get', 'value', 'dialog[open] textarea'), /charge a customer twice/);
    await browser('fill', 'dialog[open] textarea', 'Double billing after a retry.');
    assert.doesNotMatch(await browser('get', 'text', '.board'), /Double billing/);
    assert.doesNotMatch(await browser('eval', 'localStorage.getItem("mobber.room")'), /Double billing|charge a customer/);
    await click('Add to design');
    assert.match(await browser('get', 'text', '.notes-risks'), /Double billing/);
    assert.match(await browser('eval', 'localStorage.getItem("mobber.room")'), /Double billing/);
    await browser('scrollintoview', '.challenge:nth-of-type(2)');
    await browser('click', '.challenge:nth-of-type(2) .destinations button:last-child');
    await browser('wait', 'dialog[open] textarea');
    assert.match(await browser('get', 'value', 'dialog[open] textarea'), /Who can rebuild/);
    await click('Add to design');
    assert.match(await browser('get', 'text', '.notes-questions'), /Who can rebuild/);
    assert.match(await browser('get', 'text', '.notes-decisions'), /No decisions/);
    await browser('scrollintoview', '.challenge:last-of-type .dismiss');
    await browser('click', '.challenge:last-of-type .dismiss');
    await browser('wait', '--text', 'Undo dismissal');
    await browser('scrollintoview', '.response-actions .primary');
    await click('Show on projector');
    const slide = await browser('eval', 'localStorage.getItem("mobber.room")');
    assert.match(slide, /charge a customer twice/);
    assert.doesNotMatch(slide, /retired schema/);
    await click('Clear screen');
    await browser('reload');
    await browser('wait', '--text', 'History');
    await click('History 2');
    await browser('click', '.desk .list-row:first-child');
    const saved = await browser('get', 'text', '.desk .result');
    assert.match(saved, /charge a customer twice.*Risks · v2.*Open questions · v3.*Undo dismissal/s);
    await browser('scrollintoview', '.challenge:last-of-type .dismiss');
    await click('Undo dismissal');
    assert.match(await browser('get', 'text', '.challenge:last-of-type'), /retired schema/);
    await browser('focus', '.challenge:nth-of-type(2) .row .text');
    await browser('press', 'Enter');
    assert.match(await browser('get', 'value', '.task textarea'), /Who can rebuild.*offline consumer/s);
    assert.equal(prompts.length, 7);
    await click('Close request');
    await click('Close response');
    await browser('wait', '--text', 'Session history');
    await click('Switch or start a session');
    await click('New session');
    assert.doesNotMatch(await browser('get', 'text', '.board'), /Double billing/);
  }
  if (!record && !shots) {
    // An older session has no corrections field. Keep its local checks out of Claude and the room.
    const promptsBeforeCorrections = prompts.length;
    assert.equal(checks.length,0);
    await browser('set','viewport','1024','768');
    async function checkModel(name: string, local: boolean) {
      assert.equal((await browser('get','text','.local-strip select option:checked')).trim(),name);
      assert.equal((await browser('get','count','.correction-model .lucide-shield-check')).trim(),local ? '1' : '0');
    }
    async function refreshFromReview() {
      await browser('press','Escape');
      await click('Check now');
      await click('Review local corrections');
    }
    assert.equal((await browser('is','visible','.audio-info .lucide-shield-check')).trim(),'true');
    await checkModel('Qwen 3.5 9B',true);
    assert.equal((await browser('is','enabled','.local-strip .refresh-check')).trim(),'false');
    assert.equal((await browser('get','count','.local-panel .refresh-check, .local-panel input[type=checkbox], .local-panel [aria-label="Correction model"]')).trim(),'0');
    for (const line of ['Use the retry cue.', 'The retry queue is busy.']) {
      await browser('fill','.compose textarea',line);
      await click('Add note');
    }
    await click('Share live board');
    await browser('focus','.local-switch');
    await browser('press','Space');
    assert.equal((await browser('get','attr','.local-switch','aria-checked')).trim(),'true');
    await click('Check now');
    await click('Review local corrections');
    await browser('wait','--text','Also heard on #2');
    assert.equal((await browser('get','text','.open-checks b')).trim(),'1');
    assert.equal(checks.length,1);
    assert.deepEqual(correctionRequests[0],{path:'/',model:'qwen3.5:9b'});
    assert.deepEqual(JSON.parse(checks[0]!),{
      lines:[{id:1,text:'Use the retry cue.'},{id:2,text:'The retry queue is busy.'}], checked:0, rules:[],
    });
    assert.doesNotMatch(await browser('eval', 'localStorage.getItem("mobber.room")'), /retry cue|retry queue|corrections/);
    await click('Accept');
    assert.match(await browser('get','text','.feed'),/Use the retry queue/);
    await click('Undo');
    assert.match(await browser('get','text','.feed'),/Use the retry cue/);
    await click('Never suggest this pair');
    await refreshFromReview();
    await browser('wait','--text','No corrections suggested.');
    assert.equal(checks.length,2);
    assert.deepEqual(JSON.parse(checks[1]!).rules,[{kind:'never',from:'cue',to:'queue'}]);
    await browser('press','Escape');
    await browser('reload');
    await browser('wait','--text','Use the retry cue');
    assert.equal((await browser('get','attr','.local-switch','aria-checked')).trim(),'true');
    await click('Review local corrections');
    await browser('click','.dictionary summary');
    await click('Remove rule for cue');
    localState = 'pressure';
    await refreshFromReview();
    await browser('wait','--text','Paused for memory pressure');
    localState = 'unavailable';
    await refreshFromReview();
    await browser('wait','--text','Local check unavailable');
    localState = 'ready';
    await refreshFromReview();
    await browser('wait','--text','Also heard on #2');
    await click('Dismiss');
    await refreshFromReview();
    await browser('wait','--text','No corrections suggested.');
    assert.equal(checks.length,6);
    await browser('select','.dictionary > label select','+');
    await browser('fill','.dictionary form input','Fiction');
    await click('Use project');
    await browser('fill','.rule input','Raven');
    await click('Add rule');
    await refreshFromReview();
    await browser('wait','--text','No corrections suggested.');
    assert.equal(JSON.parse(checks.at(-1)!).focus,'Raven');
    assert.deepEqual(JSON.parse(checks.at(-1)!).rules,[{kind:'protect',from:'Raven',to:''}]);
    assert.match(await browser('eval','localStorage.getItem("mobber.dictionaries.v1")'),/Raven/);
    assert.doesNotMatch(await browser('eval','localStorage.getItem("mobber.dictionaries.v1")'),/retry/);
    await browser('press','Escape');
    await browser('click','.local-switch');
    assert.equal((await browser('get','attr','.local-switch','aria-checked')).trim(),'false');
    await click('Switch or start a session');
    await click('New session');
    assert.ok(stops>0);
    assert.equal((await browser('get','attr','.local-switch','aria-checked')).trim(),'false');
    await click('Review local corrections');
    await browser('click','.dictionary summary');
    assert.equal((await browser('get','count','.dictionary .entry')).trim(),'0');
    await browser('select','.dictionary > label select','Project · Fiction');
    assert.match(await browser('get','text','.dictionary .entry'),/Raven/);
    await browser('press','Escape');
    for (const line of ['A retry cue.', 'The retry queue is empty.']) {
      await browser('fill','.compose textarea',line);
      await click('Add note');
    }
    localState = 'wait';
    await browser('click','.local-switch');
    await click('Check now');
    await browser('wait','.refresh-check[aria-label="Cancel check"]');
    await browser('click','.local-switch');
    lateCheck.resolve();
    assert.equal((await browser('get','attr','.local-switch','aria-checked')).trim(),'false');
    assert.equal((await browser('get','count','.open-checks b')).trim(),'0');
    localState = 'ready';
    await browser('click','.local-switch');
    await click('Check now');
    await click('Review local corrections');
    await browser('wait','--text','Also heard on #2');
    await click('Accept');
    await browser('press','Escape');
    await browser('fill','.compose textarea','Wait for my cue, then drain the cue.');
    await click('Add note');
    await click('Check now');
    await click('Review local corrections');
    await browser('wait','--text','Based on your local dictionary.');
    assert.equal((await browser('get','count','.excerpt input')).trim(),'2');
    assert.equal((await browser('is','enabled','.suggestion .primary')).trim(),'false');
    await browser('focus','.excerpt mark:last-of-type input');
    await browser('press','Space');
    await click('Accept');
    assert.match(await browser('get','text','.feed'),/Wait for my cue, then drain the queue\./);
    await click('Undo');
    assert.match(await browser('get','text','.feed'),/Wait for my cue, then drain the cue\./);
    await click('Dismiss');
    await browser('press','Escape');
    await browser('fill','.compose textarea','Flush the cash on staging.');
    await click('Add note');
    await click('Edit entry 4');
    await browser('fill','dialog[aria-label="Edit transcript"] textarea','Flush the cash on production.');
    await click('Save changes');
    assert.doesNotMatch(await browser('eval','localStorage.getItem("mobber.dictionaries.v1")'),/staging|production/);
    await click('Check now');
    await click('Review local corrections');
    await browser('wait','--text','Inferred from context');
    assert.doesNotMatch(await browser('get','text','.evidence'),/Also heard|dictionary/);
    await click('Accept');
    assert.match(await browser('get','text','.feed'),/Flush the cache on production\./);
    // Merely choosing a remote model must never opt a local session into remote sends.
    await browser('press','Escape');
    const count = checks.length;
    await browser('select','.local-strip select','claude-haiku-5-5');
    await checkModel('Haiku 5.5',false);
    assert.equal((await browser('get','attr','.local-switch','aria-checked')).trim(),'false');
    assert.match(await browser('get','text','.capture'),/Anthropic/);
    assert.equal(checks.length,count);
    await click('Ask Claude now');
    await click('Review Claude corrections');
    await browser('wait','--text','No corrections suggested.');
    await browser('press','Escape');
    assert.equal(checks.length,count+1);
    assert.deepEqual(correctionRequests.at(-1),{path:'/claude',model:'claude-haiku-5-5'});
    assert.equal(JSON.parse(checks.at(-1)!).focus,undefined);
    assert.equal((await browser('get','attr','.local-switch','aria-checked')).trim(),'false');
    // Run one scheduled check without waiting a minute. Reload restores the browser clock.
    await browser('eval', `const schedule = window.setInterval.bind(window);
      window.setInterval = (fn,ms,...args) => {
        if (ms === 60000) window.minute = fn;
        return schedule(fn,ms,...args);
      };`);
    await browser('focus','.local-switch');
    await browser('press','Space');
    assert.equal((await browser('get','attr','.local-switch','aria-checked')).trim(),'true');
    await browser('eval','window.minute()');
    await click('Review Claude corrections');
    await browser('wait','--text','No corrections suggested.');
    assert.equal(checks.length,count+2);
    assert.equal(JSON.parse(checks.at(-1)!).focus,'cache');
    assert.deepEqual(correctionRequests.at(-1),{path:'/claude',model:'claude-haiku-5-5'});
    assert.doesNotMatch(await browser('eval', 'localStorage.getItem("mobber.room")'), /claude-haiku|Raven/);
    await browser('reload');
    await browser('wait','.local-strip select');
    await checkModel('Haiku 5.5',false);
    assert.equal((await browser('get','attr','.local-switch','aria-checked')).trim(),'false');
    assert.equal(checks.length,count+2);
    const savedModels = claudeModels;
    claudeModels = [];
    await browser('reload');
    await browser('wait','--fn','document.querySelector(".local-strip option:checked")?.textContent.includes("Unavailable")');
    await checkModel('Unavailable · Haiku 5.5',false);
    assert.equal((await browser('is','enabled','.refresh-check')).trim(),'false');
    assert.equal((await browser('is','enabled','.local-switch')).trim(),'false');
    assert.equal(checks.length,count+2);
    claudeModels = savedModels;
    await browser('reload');
    await browser('wait','--fn','document.querySelector(".local-strip option:checked")?.textContent.trim() === "Haiku 5.5"');
    await browser('select','.local-strip select','qwen3.5:4b');
    await checkModel('Qwen 3.5 4B',true);
    await browser('focus','.refresh-check');
    await browser('press','Enter');
    await click('Review local corrections');
    await browser('wait','--text','No corrections suggested.');
    await browser('press','Escape');
    assert.equal((await browser('get','attr','.local-switch','aria-checked')).trim(),'false');
    assert.deepEqual(correctionRequests.at(-1),{path:'/',model:'qwen3.5:4b'});
    await browser('select','.local-strip select','claude-haiku-5-5');
    lateCheck = Promise.withResolvers<void>();
    localState = 'wait';
    await click('Ask Claude now');
    await browser('wait','.refresh-check[aria-label="Cancel check"]');
    const beforeCancel = stops;
    await click('Cancel check');
    await browser('wait','.refresh-check[aria-label="Ask Claude now"]');
    assert.ok(stops > beforeCancel);
    await click('Ask Claude now');
    await browser('wait','.refresh-check[aria-label="Cancel check"]');
    const beforeLeaving = stops;
    assert.equal(prompts.length, promptsBeforeCorrections);
    await click('Switch or start a session');
    await click('New session');
    await browser('wait','.local-switch');
    await checkModel('Qwen 3.5 9B',true);
    assert.ok(stops > beforeLeaving, 'leaving a session cancels even a one-off Claude request');
    lateCheck.resolve();
    localState = 'ready';
    // No microphone permission or real device. Exercise the worklet with a synthetic MediaStream.
    await browser('eval', `navigator.mediaDevices.getUserMedia = async () => {
      const context = new AudioContext();
      const output = context.createMediaStreamDestination();
      const tone = context.createOscillator();
      tone.connect(output);
      tone.start();
      return output.stream;
    }`);
    await browser('set', 'viewport', '1024', '768');
    const stats = () => browser('get', 'text', '#speech-stats');
    const geeks = 'button[aria-label="Geeks"]';
    const checkCorner = async () => {
      assert.equal((await browser('eval', `(() => {
        const button = document.querySelector('${geeks}').getBoundingClientRect();
        const panel = document.querySelector('#speech-stats').getBoundingClientRect();
        const capture = document.querySelector('.capture').getBoundingClientRect();
        return button.right >= innerWidth - 30 && button.bottom >= innerHeight - 20 &&
          button.top >= document.querySelector('.desk-actions').getBoundingClientRect().bottom &&
          (innerWidth <= 900 || panel.top >= capture.bottom) &&
          panel.left >= 0 && panel.top >= 0 && panel.right === button.right && panel.bottom < button.top;
      })()`)).trim(), 'true', 'Geeks should float clear of the actions with diagnostics above it');
    };
    await browser('focus', geeks);
    await browser('press', 'Enter');
    await browser('wait', '--text', 'Waiting for a completed speech batch');
    await checkCorner();
    assert.match(await stats(), /0 batches/);
    await browser('press', 'Escape');
    assert.equal((await browser('get', 'count', '#speech-stats:popover-open')).trim(), '0');
    assert.equal((await browser('get', 'value', '.capture select')).trim(), 'mic');
    assert.match(await browser('get', 'text', '.capture select'), /Microphone[\s\S]*Mic \+ system audio[\s\S]*System audio/);
    await browser('select', '.capture select', 'both');
    assert.equal((await browser('eval', 'document.querySelector(".capture select").clientWidth >= 150')).trim(), 'true');
    await click('Start recording');
    const consent = await browser('get', 'text', 'dialog[open]');
    assert.match(consent, /all apps.*notifications/s);
    assert.match(consent, /Muting.*microphone on/s);
    await browser('press', 'Escape');
    await click('Start recording');
    assert.equal(captures, 0);
    await browser('click', 'dialog[open] .primary');
    await browser('wait', '--text', 'System audio is unavailable');
    assert.equal(clips.length, 0);
    await click('Start recording');
    await browser('click', 'dialog[open] .primary');
    await browser('wait', '--text', '00:00:01');
    assert.equal((await browser('get', 'count', '.meter')).trim(), '2');
    await click('Pause');
    await browser('wait', '--text', 'Local second.');
    assert.deepEqual(clips, ['mic', 'call']);
    assert.match(await browser('get', 'text', '.feed'), /System audio[\s\S]*Remote first\.[\s\S]*Local second\./);
    await click('Geeks');
    await browser('wait', '--text', '4.00 GiB');
    await browser('set', 'viewport', '1280', '720');
    await checkCorner();
    await browser('set', 'viewport', '390', '620');
    await browser('eval', 'scrollTo(0, document.body.scrollHeight)');
    await checkCorner();
    assert.match(await stats(), /0 pending.*Cohere 2B \+ Nemotron.*1 batch\b/s, 'simultaneous sources share a batch');
    assert.doesNotMatch(await browser('eval', 'localStorage.getItem("mobber.sessions.v1")'), /residentBytes|processing|Nemotron/);
    await click('Close diagnostics');
    await browser('set', 'viewport', '1500', '860');
    await browser('select', '.capture select', 'call');
    await browser('eval', 'navigator.mediaDevices.getUserMedia = () => { throw Error("Unexpected microphone") }');
    await click('Resume');
    assert.match(await browser('get', 'text', 'dialog[open]'), /Your microphone stays off.*Mic \+ system audio/s);
    await browser('click', 'dialog[open] .primary');
    await browser('wait', '--text', 'System audio is quiet');
    assert.match(await browser('get', 'text', '.silence'), /microphone is off.*Mic \+ system audio/s);
    await browser('wait', '--text', 'Transcribing');
    const layout = () => browser('eval', `(() => {
      const button = document.querySelector('.introduce').getBoundingClientRect();
      return [button.x, button.y, document.querySelector('.capture').offsetHeight];
    })()`);
    const pendingLayout = await layout();
    await click('Geeks');
    await browser('wait', '--text', '2 pending');
    assert.equal(await layout(), pendingLayout, 'opening diagnostics must leave the recording controls in place');
    finishClip.resolve();
    await browser('wait', '--fn', 'document.querySelectorAll(".turn").length === 4');
    assert.match(await stats(), /0 pending.*10\.00 s.*3 batches.*Queue depth.*Peak 1/s);
    assert.ok(parseFloat(await browser('get', 'text', '#speech-stats dl > div:nth-child(3) dd')) > 0, 'the second batch waited in the queue');
    await click('Geeks');
    assert.equal(await layout(), pendingLayout, 'finishing a clip must not move the speaker button or transcript');
    assert.doesNotMatch(await browser('get', 'text', '.audio-info'), /Cohere 2B/);
    assert.match(await browser('get', 'attr', '.audio-info [title]', 'title'), /Cohere 2B \+ Nemotron/);
    const statusX = () => browser('eval', 'document.querySelector(".audio-info > span").getBoundingClientRect().x');
    const recordingX = await statusX();
    await click('Pause');
    await browser('wait', '--text', 'Paused');
    assert.equal(await statusX(), recordingX, 'pausing must not shift the local transcription label');
    assert.deepEqual(clips, ['mic', 'call', 'call', 'call']);
    await browser('set', 'viewport', '1024', '768');
    await browser('click', '.turn:nth-child(3) .speaker-switch');
    await browser('fill', '#voice-name', 'Chris');
    await click('Save name');
    assert.equal((await browser('get', 'text', '.turn:nth-child(3) .speaker-switch')).trim(), 'Chris');
    await browser('focus', '.turn:last-child .speaker-switch');
    await browser('press', 'Enter');
    assert.equal((await browser('get', 'attr', '#voice-names option', 'value')).trim(), 'Chris');
    await browser('fill', '#voice-name', 'Chris');
    await browser('press', 'Enter');
    assert.match(await browser('get', 'text', '#merge-details'), /Chris.*Speaker 4/s);
    assert.equal((await browser('eval', 'document.activeElement.textContent.trim()')).trim(), '"Cancel"');
    await browser('press', 'Enter');
    assert.equal((await browser('get', 'value', '#voice-name')).trim(), 'Chris');
    assert.equal((await browser('get', 'text', '.turn:last-child .speaker-switch')).trim(), 'Speaker 4');
    await click('Save name');
    await click('Merge');
    assert.equal((await browser('get', 'count', '.turn')).trim(), '3');
    assert.match(await browser('get', 'text', '.turn:last-child'), /Chris.*Remote first\. Remote first\./s);
    await click('Edit entry 2');
    await browser('fill', 'input[list="speaker-names"]', 'chris');
    await browser('click', 'dialog[open] .check input');
    await browser('fill', 'dialog[open] textarea', 'A private draft.');
    await click('Save changes');
    assert.match(await browser('get', 'text', '#merge-details'), /Chris.*Speaker 1/s);
    await browser('press', 'Escape');
    assert.equal((await browser('get', 'value', 'dialog[open] textarea')).trim(), 'A private draft.');
    assert.match(await browser('get', 'text', '.turn:nth-child(2)'), /Speaker 1.*Local second\./s);
    await browser('fill', 'input[list="speaker-names"]', 'Chris B');
    await click('Save changes');
    assert.match(await browser('get', 'text', '.turn:nth-child(2)'), /Chris B.*A private draft\./s);
    await click('Introduce speakers');
    assert.equal((await browser('get', 'value', 'dialog[open] select')).trim(), 'call');
    assert.match(await browser('get', 'text', 'dialog[open]'), /all apps/);
    await browser('fill', 'dialog[open] input', 'Avery');
    await click('Record introduction');
    await browser('wait', '--fn', 'document.querySelector(".roster")?.textContent.includes("Avery")');
    assert.equal(clips.at(-1), 'intro call');
    await click('Done');
    assert.doesNotMatch(await browser('get', 'text', '.feed'), /Avery/);
    await click('Geeks');
    await browser('wait', '--text', '3 batches');
    await click('Switch or start a session');
    await click('New session');
    await click('Geeks');
    await browser('wait', '--text', '0 batches');
    assert.doesNotMatch(await stats(), /Nemotron|GiB/);

    // Return to an older session without optional fields after leaving the tour early.
    const legacy = {id:crypto.randomUUID(),title:'Earlier board',turns:[],seconds:0,names:{},reviews:[],decisions:['Keep the original']};
    await browser('eval', `localStorage.setItem("mobber.sessions.v1", JSON.stringify([${JSON.stringify(legacy)}, ...JSON.parse(localStorage.getItem("mobber.sessions.v1"))]))`);
    await browser('reload');
    await browser('wait','--text','Keep the original');
    assert.equal((await browser('get','count','.welcome')).trim(),'0');
    const saved = await browser('eval','localStorage.getItem("mobber.sessions.v1")');
    async function replayDiscussion() {
      await click('Switch or start a session');
      await click('Replay the tour');
      await click('Next');
      await click('Skip step');
      await browser('wait', '--text', 'Add a consumer');
      await click('Skip step');
      await click('Play discussion');
    }
    await replayDiscussion();
    await click('Show full transcript');
    await browser('wait', '--text', 'Catch up the room');
    assert.equal((await browser('get', 'count', '.turn')).trim(), '5');
    assert.match(await browser('get', 'text', '.feed'), /offline for longer than a week/);
    await browser('press','Tab');
    await browser('press','Enter');
    await browser('wait','--text','Keep the original');
    assert.equal(await browser('eval','localStorage.getItem("mobber.sessions.v1")'),saved);
    await replayDiscussion();
    await browser('wait', '--text', 'The event bus retains');
    await click('Exit tour');
    await browser('wait','--text','Keep the original');
    assert.equal((await browser('get', 'count', '.turn')).trim(), '0');
    assert.equal(await browser('eval','localStorage.getItem("mobber.sessions.v1")'),saved);
    assert.equal((await browser('eval','localStorage.getItem("mobber.room")')).trim(),'null');
  }
  if (!record) {
    // Sources live on this Mac. Each session chooses which ones Claude can read.
    await browser('set', 'viewport', '1280', '720');
    await click('Switch or start a session');
    await click('New session');
    await click('Ask Claude');
    assert.doesNotMatch(await browser('get', 'text', '.task'), /Briefing|Claude can also read/);
    await click('Close request');
    // The first evidence line on the projector, if it is on its own line and clearly smaller than the point.
    const evidence = async () => (await browser('eval', `(() => {
      const line = document.querySelector('.slide small'), size = e => parseFloat(getComputedStyle(e).fontSize);
      return line && getComputedStyle(line).display === 'block' && size(line) < size(line.parentElement) * .7 ? line.innerText : 'missing';
    })()`)).trim();
    const count = async () => (await browser('eval', 'String(parseInt(document.querySelector(".linked small").textContent))')).trim().replaceAll('"', '');
    const fits = async (selector: string) => assert.equal((await browser('eval',
      `(el => el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth)(document.querySelector('${selector}'))`)).trim(), 'true', selector + ' should fit');
    assert.equal(await count(), '0');
    await browser('click', '.linked');
    await scene('10-sources-empty');
    await click('File or folder');
    await browser('wait', '--text', '~/repos/billing-service');
    assert.equal(await count(), '1');
    await click('MCP server');
    await browser('wait', '--text', 'Team Docs');
    await browser('fill', '.linked-dialog input[type=search]', 'linear');
    assert.equal((await browser('get', 'count', '.linked-dialog .list-row')).trim(), '1');
    await scene('11-sources-servers');
    await browser('click', '.linked-dialog .list-row');
    await browser('wait', '--text', 'Make sure this token is read-only');
    await browser('click', '.linked-dialog input[value=claude]');
    assert.match(await browser('get', 'text', '.linked-dialog'), /This sign-in may also make changes/);
    assert.equal((await browser('get', 'count', '.linked-dialog input[type=password]')).trim(), '0');
    await browser('click', '.linked-dialog input[value=token]');
    await click('Use it');
    await browser('fill', '.linked-dialog input[type=password]', 'wrong');
    await click('Connect');
    await browser('wait', '--text', 'didn’t accept that token');
    await browser('fill', '.linked-dialog input[type=password]', 'fictional-token');
    await scene('12-sources-token');
    await click('Connect');
    await browser('wait', '--text', 'Choose what Claude can use');
    assert.deepEqual(sourceRequests.at(-1), { path: '/check', body: { name: 'Linear', url: 'https://mcp.linear.app/mcp/readonly', auth: 'token', token: 'fictional-token' } });
    assert.deepEqual(JSON.parse(await browser('eval', '[...document.querySelectorAll(".tools")].map(s => s.querySelectorAll("input").length)')), [3, 2, 1, 0],
      'Tools that make changes must have no switch');
    await scene('13-sources-tools');
    await click('Add with 2 tools');
    await browser('wait', '--text', 'Token in Keychain');
    assert.deepEqual(sourceRequests.at(-1), { path: '/add', body: { check: 'check-1', tools: ['list_issues', 'get_issue'] } });
    assert.equal(await count(), '2');
    await fits('.linked-dialog');
    await scene('14-sources');
    assert.doesNotMatch(await browser('eval', 'JSON.stringify(localStorage)'), /fictional-token/);
    await click('Done');

    // A new session starts with the same choices. Changing them leaves the first session alone.
    await browser('fill', '[aria-label="Session title"]', 'First choices').catch(() => {});
    await click('Switch or start a session');
    await click('New session');
    assert.equal(await count(), '2');
    await browser('click', '.linked');
    await browser('click', '.linked-dialog .item:last-child input');
    await click('Done');
    assert.equal(await count(), '1');
    await browser('reload');
    await browser('wait', '--fn', `parseInt(document.querySelector('.linked small')?.textContent) === 1`);
    const chosen = JSON.parse(JSON.parse(await browser('eval', 'JSON.stringify(JSON.parse(localStorage.getItem("mobber.sessions.v1")).map(s => s.linked?.length ?? 0).sort())')));
    assert.deepEqual(chosen.slice(-2), [1, 2]);

    // Sources give Claude something to read before anyone speaks.
    await browser('set', 'viewport', '1024', '768');
    await click('Ask Claude');
    await click('Challenge');
    await fits('.task-content');
    await browser('set', 'viewport', '1280', '720');
    await click('Briefing');
    assert.equal((await browser('is', 'enabled', '.model-choice .send')).trim(), 'true');
    await scene('15-briefing');
    await click('Send to Claude');
    await browser('wait', '--text', 'Reading billing-service/src/charge.ts');
    assert.match(await browser('get', 'text', '.result'), /old-notes is missing/);
    release.resolve();
    await browser('wait', '--text', 'Claude opened 1 item');
    assert.deepEqual(linkedRequests[0].sources, [library[0]!.id]);
    assert.equal(linkedRequests[0].investigate, undefined);
    assert.match(await browser('get', 'text', '.result'), /Sources \(1\)/);
    await click('Close response');

    await browser('fill', '.compose textarea', 'We charge once for each event.');
    await click('Add note');
    await click('Share live board');
    await browser('tab', 't1');
    await click('Ask Claude');
    await click('Challenge');
    await browser('wait', '.deep input');
    await browser('click', '.deep input');
    await scene('16-challenge');
    await click('Send to Claude');
    await browser('wait', '--text', 'Review 1 design change');
    assert.match(linkedRequests[1].investigate, /We charge once/);
    assert.match(await browser('get', 'text', '.challenge'), /twice\.\s+Billing charges before.*Question.*Test.*Sources \(2\)/s);
    assert.doesNotMatch(await browser('get', 'text', '.result'), /payments\.create|March outage/, 'Sources start closed');
    assert.equal((await browser('eval', `(() => {
      const left = e => { const r = document.createRange(); r.selectNodeContents(e); return Math.round(r.getBoundingClientRect().left) };
      const [h, ...rest] = document.querySelectorAll('.challenge h3, .challenge > p, .challenge .destinations');
      return rest.length === 4 && rest.every(e => Math.abs(left(e) - left(h.lastChild)) <= 1);
    })()`)).trim(), 'true', 'The heading and the text under it share one left edge');
    await browser('scrollintoview', '.challenge summary');
    await browser('click', '.challenge summary');
    assert.match(await browser('get', 'text', '.challenge'), /charge\.ts\s+billing-service\/src · line 12.*payments\.create.*March outage\s+Linear · BILL-42\s+“Three customers/s);
    await browser('scrollintoview', '.result > .sources summary');
    await browser('click', '.result > .sources summary');
    assert.match(await browser('get', 'text', '.result > .sources'), /Notion\s+Page/);
    assert.doesNotMatch(await browser('get', 'text', '.result'), /7d1f04c2/);
    assert.match(await browser('get', 'text', '.result'), /Left out 1 design change/);
    await scene('17-evidence');
    await click('Review 1 design change');
    assert.match(await browser('get', 'text', 'dialog[open]'), /Sources \(2\)/);
    await click('Apply 1 change');
    assert.match(await browser('get', 'text', '.document'), /Sources \(2\)/);
    await click('Show on projector');
    const design = await browser('eval', 'localStorage.getItem("mobber.room")');
    assert.doesNotMatch(design, /We charge once|payments\.create/, 'The projector names the evidence without the words or the code');
    await browser('tab', 't2');
    await browser('wait', '--text', 'A retry can charge twice');
    assert.match(await evidence(), /^"Transcript: \S+ \d\d:\d\d:\d\d · Sources: billing-service\/src\/charge\.ts:12"$/);
    await scene('17-projected-design');
    await browser('tab', 't1');
    await click('Clear screen');
    await browser('eval', 'document.querySelector(".desk nav button:last-child")?.click()');
    await click('History 2');
    await browser('click', '.desk .list-row:first-child');
    await browser('scrollintoview', '.response-actions .primary');
    await click('Show on projector');
    const room = await browser('eval', 'localStorage.getItem("mobber.room")');
    assert.match(room, /charge a customer twice/);
    assert.doesNotMatch(room, /payments\.create|Three customers/, 'The projector names the evidence without the code or the quote');
    await browser('tab', 't2');
    await browser('wait', '--text', 'charge a customer twice');
    assert.equal(await evidence(), '"Sources: Notion page"');
    const projected = await browser('get', 'text', 'body');
    assert.match(projected, /Sources: billing-service\/src\/charge\.ts:12, Linear BILL-42/);
    assert.doesNotMatch(projected, /Three customers|7d1f04c2/);
    await browser('tab', 't1');
    await click('Clear screen');

    await browser('click', '.linked');
    await click('Remove billing-service');
    await scene('18-sources-remove');
    await browser('click', '.linked-dialog .danger');
    await browser('wait', '--fn', 'document.querySelectorAll(".linked-dialog .item").length === 1');
    assert.equal(await count(), '0');
    await click('Done');
  }
  console.log('Checkpoint, review, retry, session isolation, room board, projector privacy, linked sources and Ask Claude passed.');
} finally {
  lateCheck.resolve();
  finishClip.resolve();
  release.resolve();
  await server.close();
  await browser('close');
}
