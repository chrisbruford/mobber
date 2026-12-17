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

const prompts: { prompt: string; session?: string }[] = [];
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
// Serve a separate build. This process has no connection to the speech worker or Claude.
const server = await preview({
  configFile: false, build: { outDir: '.mobber/ui' }, preview: { host: '127.0.0.1', port: 0 },
  plugins: [{ name: 'sample-discussion', configurePreviewServer({ middlewares }) {
    middlewares.use('/speakers', (_req, res) => res.end('[]'));
    middlewares.use('/checkpoint', async (req, res) => {
      let body = '';
      for await (const chunk of req) body += chunk;
      prompts.push(JSON.parse(body));
      if (prompts.length === 3) return res.end('{"delta":"Partial answer"}\n');
      const reply = prompts.length === 1 ? first : prompts.length === 5 ? exploration : second;
      res.end(JSON.stringify({ ...reply, session: id }) + '\n');
    });
  } }],
});

try {
  if (record || shots) await mkdir(out, { recursive: true });
  await browser('open', server.resolvedUrls!.local[0]!);
  await browser('set', 'viewport', '1360', '860');
  await browser('wait', '--text', 'Try a sample discussion');
  if (record) await browser('record', 'start', resolve(out, 'design.mp4'), '--cursor');
  await click('Try a sample discussion');
  await scene('01-discussion');
  await click('Checkpoint');
  await click('Send to Claude');
  await browser('wait', '--text', 'Review 3 design changes');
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
  await click('Ask Claude');
  await click('Challenge');
  if (record) await pause(1000);
  await click('Send to Claude');
  await browser('wait', '--text', 'Review 2 design changes');
  assert.equal(prompts.length, 2);
  assert.equal(prompts[1]?.session, id);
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
  assert.doesNotMatch(await browser('get', 'text', 'body'), /Asha|Tom|Mina|Start recording/);
  assert.equal((await browser('eval', 'document.querySelectorAll("button, input, textarea").length')).trim(), '0');
  await scene('06-projector');
  await browser('tab', 't1');
  await browser('set', 'viewport', '1280', '720');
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
  console.log('Checkpoint, review, retry, session isolation, room board, projector privacy and Ask Claude passed.');
} finally {
  await server.close();
  await browser('close');
}
