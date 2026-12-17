import test from 'node:test';
import assert from 'node:assert/strict';
import { boardFor, flowSteps, exampleSession } from '../src/board.ts';
import { applySuggestions, finishReview, newSession, prepare, type Review } from '../src/session.ts';
import { designItems, restoreDesign, saveItem } from '../src/design.ts';

test('the room only gets saved board content, even on an old session with unreviewed edits', () => {
  const s = newSession('Recovery');
  s.claude = 'private session';
  s.turns.push({ speaker: 'Sam', text: 'private line', time: 1 });
  const r: Review = { action: 'Checkpoint', time: 10, text: 'private answer', focus: 'private focus' };
  finishReview(s, r, prepare(s, 'Checkpoint', ''), [
    { section: 'questions', text: 'How do we retry?', sources: [1], target: 0 }
  ]);
  assert.deepEqual(boardFor(s).questions, []);
  assert.equal(boardFor(s).checkpoint, 10);
  assert.equal(applySuggestions(s, r), undefined);
  const board = boardFor(s);
  assert.deepEqual(board.questions, ['How do we retry?']);
  assert.deepEqual(board.decisions, []);
  assert.doesNotMatch(JSON.stringify(board), /private|Sam|sources/);
  s.decisions.unshift('Use a queue.');
  restoreDesign(s, 0);
  assert.deepEqual(boardFor(s).questions, []);
  assert.deepEqual(boardFor(s).decisions, ['Use a queue.']);
  assert.deepEqual(boardFor(newSession()).decisions, []);
});

test('simple flows branch at their last step and complex prose stays readable as text', () => {
  assert.deepEqual(flowSteps('A -> B → C, D'), [['A'], ['B'], ['C', 'D']]);
  for (const text of ['A', ' -> B', 'A -> B,', 'A → → C', 'A -> B -> C -> D -> E', 'a'.repeat(36) + ' -> B'])
    assert.equal(flowSteps(text), undefined);
  const s = newSession();
  saveItem(s, 'problem', 'Recover missed events.');
  assert.deepEqual(boardFor(s).proposal, ['Recover missed events.']);
  saveItem(s, 'architecture', 'Keep a snapshot.');
  assert.deepEqual(boardFor(s).proposal, ['Keep a snapshot.']);
  saveItem(s, 'architecture', 'A → B');
  assert.deepEqual(boardFor(s).flow, [['A'], ['B']]);
  saveItem(s, 'architecture', 'A → C', designItems(s)[2]);
  assert.deepEqual(boardFor(s).flow, [['A'], ['C']]);
});

test('a checkpoint and a question can work independently with the same current topic', () => {
  const s = exampleSession();
  const check = prepare(s, 'Checkpoint', '');
  assert.ok(check.prompt.includes(s.topic!));
  assert.match(check.prompt, /what changed/i);
  const question = prepare(s, 'Ask Claude', 'How would replay work?');
  assert.match(question.prompt, /How would replay work/);
  assert.doesNotMatch(question.prompt, /what changed/i);
  assert.deepEqual(boardFor(s).flow, [['Account service'], ['Event bus'], ['Billing', 'CRM']]);
  assert.equal(boardFor(s).checkpoint, undefined);
  assert.equal(s.reviews.length, 0);
});
