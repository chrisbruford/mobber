import test from 'node:test';
import assert from 'node:assert/strict';
import { assignSpeaker, exportNotes, nameVoice, newSession, numberedVoice, prepare, timestamp, transcriptBlocks } from '../src/session.ts';
import { claudeArgs } from '../claude.ts';
import { speechText } from '../src/audio.ts';

test('Whisper silence markers do not create transcript entries or remove spoken words', () => {
  assert.equal(speechText(' [ Silence ] [BLANK_AUDIO] '), '');
  assert.equal(speechText('Okay. [silence] Very interesting.'), 'Okay. Very interesting.');
  assert.equal(speechText('Silence the alert for [billing].'), 'Silence the alert for [billing].');
});

test('the transcript grows until a speaker change and regroups after a correction', () => {
  const s = newSession();
  s.names = { a: 'Chris', b: 'Speaker 2' };
  s.turns.push({ speaker: 'a', time: 0, text: 'We want' });
  s.turns[0]!.sent = prepare(s, 'Summarise', '').sent[0]!;
  s.turns.push({ speaker: 'a', time: 10, text: 'one conversation.' });
  assert.equal(transcriptBlocks(s).length, 1);
  assert.equal(prepare(s, 'Summarise', '').count, 1);
  s.turns.push({ speaker: 'b', time: 30, text: 'One more thing.' },
    { speaker: 'a', time: 39, text: 'What' }, { speaker: 'a', time: 50, text: 'about notes?' });
  assert.deepEqual(transcriptBlocks(s).map(b => [b.name, b.time, b.turns.length]),
    [['Chris', 0, 2], ['Speaker 2', 30, 1], ['Chris', 39, 2]]);
  assignSpeaker(s, [], [s.turns[2]!], 'Chris');
  const [block] = transcriptBlocks(s);
  assert.deepEqual(block!.turns, s.turns);
  assert.equal(block!.text, 'We want one conversation. One more thing. What about notes?');
  assert.equal(s.turns.length, 5);
});

test('reassigning a paragraph links only its clips to the introduced speaker', () => {
  const s = newSession();
  s.names = { old: 'Chris', me: 'Chris', other: 'Speaker 2' };
  s.turns = ['me', 'other', 'other', 'me', 'other'].map((speaker, i) =>
    ({ speaker, time: i * 10, text: 'Part ' + i }));
  prepare(s, 'Summarise', '', 'all').sent.forEach((line, i) => { s.turns[i]!.sent = line; });
  const paragraph = transcriptBlocks(s)[1]!;
  // A new clip can arrive while the speaker picker is open.
  s.turns.push({ speaker: 'other', time: 50, text: 'Still speaking.' });
  assignSpeaker(s, ['me'], paragraph.turns, 'Chris');
  assert.deepEqual(s.turns.map(t => t.speaker), ['me', 'me', 'me', 'me', 'other', 'other']);
  assert.equal(s.names.other, 'Speaker 2');
  assert.deepEqual(transcriptBlocks(s).map(b => b.turns.length), [4, 2]);
  const next = prepare(s, 'Summarise', '');
  assert.equal(next.count, 3);
  assert.match(next.prompt, /#2 \[00:00:10\] Chris: Part 1/);
  assert.match(next.prompt, /#3 \[00:00:20\] Chris: Part 2/);
  s.names.me = 'Christopher';
  assert.match(exportNotes(s), /#2 \[00:00:10\] Christopher: Part 1/);
  assert.match(exportNotes(s), /#5 \[00:00:40\] Speaker 2: Part 4/);
});

test('an unknown clip can move to a saved speaker or a manually entered name', () => {
  const s = newSession();
  s.names = { a: 'Chris' };
  s.turns = [{ speaker: '', text: 'Yes.', time: 1 }, { speaker: '', text: 'Okay.', time: 2 }];
  assignSpeaker(s, [], [s.turns[0]!], 'Chris');
  assert.deepEqual(s.turns.map(t => t.speaker), ['a', '']);
  assignSpeaker(s, [], [s.turns[1]!], 'Mina');
  assert.equal(s.turns[1]!.speaker, 'Mina');
});

test('naming a numbered voice updates all its clips and later matches without an introduction', () => {
  const s = newSession();
  s.names = { a: 'Chris', b: 'Speaker 2', c: 'Speaker 3' };
  s.turns = ['c', 'c', 'a', 'c', 'b'].map((speaker, time) => ({ speaker, time, text: 'Part ' + time }));
  prepare(s, 'Summarise', '', 'all').sent.forEach((line, i) => { s.turns[i]!.sent = line; });
  const passage = transcriptBlocks(s)[0]!;
  assert.equal(numberedVoice(s, passage.turns), 'c');
  assert.equal(nameVoice(s, passage.turns, '  Priya  '), undefined);
  assert.equal(s.names.c, 'Priya');
  assert.equal(prepare(s, 'Summarise', '').count, 3);
  s.turns.push({ speaker: 'c', time: 5, text: 'Another idea.' });
  assert.deepEqual(transcriptBlocks(s).map(b => b.name), ['Priya', 'Chris', 'Priya', 'Speaker 2', 'Priya']);
  assert.match(exportNotes(s), /Priya: Another idea/);
  assert.equal(numberedVoice(s, passage.turns), undefined);
});

test('two detected voices can share a name across past and future clips without losing their IDs', () => {
  const s = newSession();
  s.names = { a: 'Speaker 1', b: 'Mina', d: 'Speaker 4' };
  s.turns = ['a', 'd', 'b', 'd'].map((speaker, time) => ({ speaker, time, text: 'Part ' + time }));
  assert.equal(nameVoice(s, [s.turns[0]!], 'Chris'), undefined);
  prepare(s, 'Checkpoint', '').sent.forEach((line, i) => { s.turns[i]!.sent = line; });

  assert.deepEqual(nameVoice(s, [s.turns[1]!], ' chris '), { from: 'Speaker 4', to: 'Chris' });
  assert.equal(s.names.d, 'Speaker 4');
  assert.equal(prepare(s, 'Checkpoint', '').count, 0);
  assert.equal(nameVoice(s, [s.turns[1]!], ' chris ', 'Chris'), undefined);
  assert.deepEqual(s.names, { a: 'Chris', b: 'Mina', d: 'Chris' });
  const next = prepare(s, 'Checkpoint', '');
  assert.equal(next.count, 2);
  assert.ok(next.prompt.includes('["#2 [00:00:01] Chris: Part 1","#4 [00:00:03] Chris: Part 3"]'));

  s.turns.push({ speaker: 'a', time: 4, text: 'Part 4' }, { speaker: 'd', time: 5, text: 'Part 5' });
  assert.deepEqual(transcriptBlocks(s).map(b => [b.name, b.text]), [
    ['Chris', 'Part 0 Part 1'], ['Mina', 'Part 2'], ['Chris', 'Part 3 Part 4 Part 5'],
  ]);
  assert.deepEqual(s.turns.map(t => t.speaker), ['a', 'd', 'b', 'd', 'a', 'd']);
  assert.match(exportNotes(s), /#5 \[00:00:04\] Chris: Part 4\n\n#6 \[00:00:05\] Chris: Part 5/);
});

test('a name already used by an introduction or a manual clip needs its own confirmation', () => {
  const s = newSession();
  s.names = { a: 'Speaker 1', b: 'Chris' };
  const voice = { speaker: 'a', time: 0, text: 'Hello' };
  s.turns = [voice, { speaker: 'Mina', time: 1, text: 'Hi' }];
  assert.deepEqual(nameVoice(s, [voice], 'Chris'), { from: 'Speaker 1', to: 'Chris' });
  assert.deepEqual(nameVoice(s, [voice], 'mina', 'Chris'), { from: 'Speaker 1', to: 'Mina' });
  assert.equal(s.names.a, 'Speaker 1');
  assert.equal(nameVoice(s, [voice], 'Chris B'), undefined);
  assert.deepEqual(s.names, { a: 'Chris B', b: 'Chris' });
});

test('only a non-reserved name on a single numbered voice can be saved', () => {
  const s = newSession();
  s.names = { a: 'Speaker 1', b: 'Chris' };
  const voice = { speaker: 'a', time: 0, text: 'Hello' };
  for (const speaker of ['', 'Note', 'Speaker 1', 'b']) {
    assert.equal(numberedVoice(s, [{ ...voice, speaker }]), undefined);
  }
  assert.equal(numberedVoice(s, [voice, { ...voice, speaker: 'b' }]), undefined);
  for (const name of [' ', 'Unknown', 'Note', 'Speaker 4']) {
    assert.ok(nameVoice(s, [voice], name));
  }
  assert.equal(s.names.a, 'Speaker 1');
});

test('manual notes and unidentified speakers stay separate', () => {
  const s = newSession();
  for (const speaker of ['Chris', 'Note', 'Note', 'Chris', '', '']) {
    s.turns.push({ speaker, time: 0, text: 'Hello' });
  }
  assert.equal(transcriptBlocks(s).length, 6);
});

test('resuming sends changes plus approved decisions and leaves new discussion for the next checkpoint', () => {
  const s = newSession('Notifications');
  s.names.a = 'Speaker 1';
  s.turns.push({ speaker: 'a', time: 3, text: 'Maybe use a queue?' });
  const first = prepare(s, 'Summarise', '');
  assert.equal(first.count, 1);
  assert.equal(first.session, undefined);
  assert.match(first.prompt, /Speaker 1: Maybe use a queue/);
  assert.equal(s.turns[0]!.sent, undefined);
  s.turns.push({ speaker: 'Note', time: 12, text: 'Duplicates?' });
  s.claude = crypto.randomUUID();
  first.sent.forEach((text,i) => { s.turns[i]!.sent = text; });
  s.decisions.push('Delivery must be idempotent.');
  const next = prepare(s, 'Challenge', 'Test an outage');
  assert.equal(next.session, s.claude);
  assert.doesNotMatch(next.prompt, /Maybe use a queue/);
  assert.match(next.prompt, /Duplicates/);
  assert.match(next.prompt, /Delivery must be idempotent/);
  assert.match(next.prompt, /Test an outage/);
  s.names.a = 'Emma';
  const correction = prepare(s, 'Challenge', '');
  assert.match(correction.prompt, /#1 .*Emma: Maybe use a queue/);
  assert.equal(correction.count, 2);
  const restart = prepare(s, 'Challenge', '', 'all');
  assert.equal(restart.session, undefined);
  assert.equal(restart.count, 2);
});

test('session export separates suggestions from decisions and omits internal identifiers', () => {
  const s = newSession('Billing');
  s.claude = crypto.randomUUID();
  s.reviews.push({ action: 'Draft ADR', focus: '', text: 'Proposal only', time: 0 });
  const md = exportNotes(s);
  assert.ok(md.includes('## Approved decisions\n\n## Checkpoints'));
  assert.ok(md.includes('Proposal only'));
  assert.ok(!md.includes(s.claude));
  assert.ok(!md.includes(s.id));
  assert.equal(timestamp(3661.6), '01:01:01');
});

test('checkpoints and exports only name speakers who appear in the transcript', () => {
  const s = newSession();
  const id = crypto.randomUUID();
  s.names[id] = 'Priya';
  s.names[crypto.randomUUID()] = 'Joel';
  s.turns.push({ speaker: id, time: 0, text: 'Keep the event.' });
  for (const text of [prepare(s, 'Summarise', '').prompt, exportNotes(s)]) {
    assert.match(text, /Priya: Keep the event/);
    assert.doesNotMatch(text, /Joel/);
    assert.ok(!text.includes(id));
  }
});

test('Claude has no tools and uses the explicit meeting session', () => {
  const id = crypto.randomUUID();
  const args = claudeArgs(id);
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.deepEqual(args.slice(-2), ['--resume', id]);
  assert.ok(args.includes('--safe-mode') && args.includes('--strict-mcp-config'));
  assert.ok(!claudeArgs().includes('--resume'));
  assert.ok(!args.includes('--continue'));
});
