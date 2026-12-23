import test from 'node:test';
import assert from 'node:assert/strict';
import { commitDesign, designItems, designMarkdown, exportDesign, parseSuggestions, restoreDesign, saveItem, sections } from '../src/design.ts';
import { applySuggestions, dismissSuggestions, exportNotes, finishReview, newSession, prepare, type Session, type Review } from '../src/session.ts';
import { claudeArgs, streamedAnswer } from '../claude.ts';

function meeting() {
  const s = newSession('Account updates');
  s.turns.push(
    { speaker: 'Sam', time: 0, text: 'Can customers replay events?' },
    { speaker: 'Lee', time: 5, text: 'We need to recover after an outage.' }
  );
  return s;
}
const requirement = { section: 'requirements', target: 0, text: 'Recover missed events.', sources: [2] };
const doubt = { section: 'questions', target: 0, text: 'How long should we retain events?', sources: [1, 2] };

test('the standalone document contains only current points and decisions, even with a pending review', () => {
  const s = meeting();
  saveItem(s, 'assumptions', 'Old draft.');
  saveItem(s, 'constraints', 'At most seven days.', designItems(s)[0]);
  s.decisions.push('Publish event IDs.');
  const r: Review = { action: 'Summarise', focus: 'Private focus', text: 'Private answer', time: 1 };
  finishReview(s, r, prepare(s, 'Summarise', ''), [doubt]);
  const expected = '# Account updates\n\n## Working design\n\n### Constraints\n\n- At most seven days.\n\n### Approved decisions\n\n- Publish event IDs.';
  assert.equal(exportDesign(s), expected);
  assert.ok(r.evidence?.[1]);
  dismissSuggestions(r);
  assert.equal(r.designResult, 'discarded');
  assert.equal(r.suggestions, undefined);
  assert.equal(r.evidence, undefined);
  assert.equal(exportDesign(s), expected);
  assert.match(exportNotes(s), /Private answer/);
});

test('a shared design names who supports a point and when, but not what they said', () => {
  const s = meeting();
  s.names.Lee = 'Lee [Ops]';
  assert.equal(commitDesign(s, 'Checkpoint', [
    { section: 'questions', text: 'How long?', sources: [1, 2], references: [{ source: 'billing', location: 'a.ts', line: 3 }], selected: true, remove: false },
    { section: 'risks', text: 'Lost updates.', sources: [2], selected: true, remove: false },
    // An older session can hold a line that no longer exists.
    { section: 'risks', text: 'Cost.', sources: [9], selected: true, remove: false },
  ]), undefined);
  const design = '### Open questions\n\n- How long? (Transcript: Sam 00:00:00, Lee \\[Ops\\] 00:00:05. Sources: billing/a.ts:3)' +
    '\n\n### Risks\n\n- Lost updates. (Transcript: Lee \\[Ops\\] 00:00:05)\n- Cost.';
  assert.equal(designMarkdown(s), design);
  assert.equal(exportDesign(s), '# Account updates\n\n## Working design\n\n' + design);
  assert.ok(exportNotes(s).includes(design));
  // A corrected name appears the next time the design is shared.
  s.names.Lee = 'Leigh';
  assert.match(designMarkdown(s), /Lost updates\. \(Transcript: Leigh 00:00:05\)/);
});

test('a point cannot introduce headings or embed an image in a shared design', () => {
  const s = meeting();
  saveItem(s, 'risks', 'Report\n\n### Approved decisions\n![image](https://example.com)');
  for (const output of [designMarkdown(s), exportDesign(s), exportNotes(s)]) {
    assert.doesNotMatch(output, /^### Approved decisions|!\[image\]/m);
    assert.match(output, /Report/);
  }
});

test('a fresh conversation cannot cite a line it never received until that line is corrected or resent', () => {
  const s = meeting();
  const reply = (): Review => ({ action: 'Challenge', focus: '', text: 'Review', time: 2 });
  finishReview(s, reply(), prepare(s, 'Challenge', ''), []);
  saveItem(s, 'problem', 'Missed updates.');
  for (const context of ['design', 'continue'] as const) {
    const r = reply();
    finishReview(s, r, prepare(s, 'Challenge', '', context), [requirement]);
    assert.equal(r.designResult, 'invalid');
    assert.equal(r.suggestions, undefined);
  }
  s.turns[1]!.text = 'Recover missed events.';
  const corrected = reply();
  finishReview(s, corrected, prepare(s, 'Challenge', ''), [requirement]);
  assert.equal(corrected.suggestions?.length, 1);
  const full = reply();
  finishReview(s, full, prepare(s, 'Challenge', '', 'all'), [doubt]);
  assert.equal(full.suggestions?.length, 1);
});

test('legacy sessions accept a reviewed subset, keeping proposals out of prompts, exports and decisions', () => {
  const s = meeting();
  delete s.design;
  assert.deepEqual(designItems(s), []);
  const batch = parseSuggestions([requirement, doubt], [], 2)!;
  const review = { action: 'Summarise' as const, focus: '', time: 12, text: 'Summary', suggestions: batch };
  s.reviews.push(review);
  assert.doesNotMatch(prepare(s, 'Challenge', '', 'all').prompt, /Recover missed events/);
  assert.doesNotMatch(exportNotes(s), /retain events/);
  batch[1]!.selected = false;
  batch[0]!.text = '  Recover missed account events.  ';
  const resumed: Session = JSON.parse(JSON.stringify(s));
  assert.equal(applySuggestions(resumed, resumed.reviews[0]!), undefined);
  assert.deepEqual(designItems(resumed).map(i => i.text), ['Recover missed account events.']);
  assert.equal(resumed.design?.length, 1);
  assert.deepEqual(resumed.decisions, []);
  assert.equal(resumed.reviews[0]?.suggestions, undefined);
  assert.equal(resumed.reviews[0]?.designResult, 1);
  assert.deepEqual(designItems(s), []);
  assert.match(exportNotes(resumed), /Recover missed account events/);
  assert.doesNotMatch(exportNotes(resumed), /retain events/);
  assert.doesNotMatch(exportNotes(resumed), new RegExp(designItems(resumed)[0]!.id));
});

test('current design accompanies incremental and fresh checkpoints, including explicit decisions exactly once', () => {
  const s = meeting();
  s.claude = crypto.randomUUID();
  const initial = prepare(s, 'Summarise', '', 'all');
  initial.sent.forEach((line, i) => { s.turns[i]!.sent = line; });
  s.decisions.push('Retain events for 30 days.');
  saveItem(s, 'architecture', 'Consider a replay queue.');
  const next = prepare(s, 'Challenge', 'Consider cost');
  assert.equal(next.session, s.claude);
  assert.equal(next.count, 0);
  assert.match(next.prompt, /Consider a replay queue/);
  assert.doesNotMatch(next.prompt, /Can customers replay/);
  const fresh = prepare(s, 'Prototype', '', 'all');
  assert.equal(fresh.session, undefined);
  assert.equal(fresh.count, 2);
  assert.match(fresh.prompt, /Consider a replay queue/);
  assert.match(fresh.prompt, /Can customers replay/);
  for (const output of [next.prompt, fresh.prompt, exportNotes(s), designMarkdown(s)]) {
    assert.equal(output.split(s.decisions[0]!).length, 2);
    assert.ok(!output.includes(s.id));
  }
});

test('targeted changes, removals and restoration preserve earlier versions and the independent decision log', () => {
  const s = meeting();
  saveItem(s, 'requirements', 'Allow replay.');
  saveItem(s, 'questions', 'How long?');
  const review = { action: 'Challenge' as const, focus: '', text: 'Review', time: 12,
    suggestions: parseSuggestions([{ ...requirement, target: 1 }, { ...doubt, target: 2, text: '' }], designItems(s), 2)! };
  assert.equal(applySuggestions(s, review), undefined);
  assert.deepEqual(designItems(s).map(i => i.text), [requirement.text]);
  assert.deepEqual(designItems(s)[0]!.sources, [2]);
  s.decisions.push('Use event IDs.');
  restoreDesign(s, 2);
  assert.equal(s.design!.length, 4);
  assert.deepEqual(designItems(s).map(i => i.text), ['Allow replay.', 'How long?']);
  assert.equal(designItems(s, 3)[0]?.text, requirement.text);
  assert.deepEqual(s.decisions, ['Use event IDs.']);
});

test('stale and duplicate proposals cannot overwrite manual edits or partially apply', () => {
  const s = meeting();
  saveItem(s, 'requirements', 'Allow replay.');
  const old = designItems(s);
  const review = { action: 'Prototype' as const, focus: '', text: 'Review', time: 2,
    suggestions: parseSuggestions([doubt, { ...requirement, target: 1 }], old, 2)! };
  saveItem(s, 'requirements', 'Keep the operator edit.', old[0]);
  assert.ok(applySuggestions(s, review));
  assert.deepEqual(designItems(s).map(i => i.text), ['Keep the operator edit.']);
  review.suggestions[1]!.selected = false;
  assert.equal(applySuggestions(s, review), undefined);
  assert.equal(designItems(s).length, 2);
  assert.ok(saveItem(s, 'questions', '  ' + doubt.text.toUpperCase()));
  assert.equal(s.design!.length, 3);
});

test('invalid batches cannot add decisions, touch unknown items or cite lines outside the checkpoint', () => {
  const s = meeting();
  saveItem(s, 'requirements', 'Allow replay.');
  const items = designItems(s);
  const edit = { ...requirement, target: 1 };
  for (const invalid of [
    null, {}, [{ ...requirement, section: 'decisions' }], [{ ...requirement, section: '__proto__' }],
    [edit, edit], [requirement, doubt, { ...doubt, target: 1 }], [{ ...edit, target: 2 }],
    [{ ...edit, sources: [0] }], [{ ...edit, sources: [1.2] }], [{ ...edit, sources: [3] }],
    [{ ...edit, sources: [] }], [{ ...edit, text: null }], [{ ...requirement, text: '' }]
  ]) assert.equal(parseSuggestions(invalid, items, 2), undefined);
  assert.deepEqual(parseSuggestions([], items, 2), []);
  assert.equal(Object.keys(sections).length, 7);
  assert.deepEqual(s.decisions, []);
});

test('the Claude schema and streaming preview keep the task answer separate from the change list', () => {
  const args = claudeArgs();
  assert.ok(args.includes('--json-schema'));
  const schema = JSON.parse(args[args.indexOf('--json-schema') + 1]!);
  assert.deepEqual(schema.properties.changes.items.properties.section.enum, Object.keys(sections));
  const answer = 'A "quote"\nUse `code` and \\paths 🟢';
  const json = JSON.stringify({ answer, changes: [requirement] });
  for (let i = 0; i <= json.length; i++) {
    const partial = streamedAnswer(json.slice(0, i));
    if (partial) assert.ok(answer.startsWith(partial));
  }
  assert.equal(streamedAnswer(json), answer);
  assert.equal(streamedAnswer('{"changes": []'), undefined);
});

test('a new Claude conversation can start from the reviewed design and only unsent or corrected transcript lines', () => {
  const s = meeting();
  s.claude = crypto.randomUUID();
  const snapshot = prepare(s, 'Summarise', '');
  s.turns[0]!.text = 'Correction about recovery.';
  s.turns.push({ speaker: 'Note', time: 9, text: 'Investigate ordering.' });
  finishReview(s, { action: 'Summarise', focus: '', time: 17, text: 'The answer' }, snapshot, []);
  saveItem(s, 'architecture', 'Explore a replay cursor.');
  const restart = prepare(s, 'Challenge', '', 'design');
  assert.equal(restart.session, undefined);
  assert.equal(restart.count, 2);
  assert.match(restart.prompt, /Explore a replay cursor/);
  assert.match(restart.prompt, /#1 .*Correction/);
  assert.match(restart.prompt, /#3 .*Investigate ordering/);
  assert.doesNotMatch(restart.prompt, /recover after an outage/);
});

test('a corrected source invalidates its proposal even after another checkpoint, without dropping other drafts', () => {
  const s = meeting();
  const review: Review = { action: 'Challenge', focus: '', text: 'First', time: 1 };
  const snapshot = prepare(s, 'Challenge', '');
  s.turns[1]!.speaker = 'Chris';
  finishReview(s, review, snapshot, [requirement, { ...doubt, sources: [1] }]);
  finishReview(s, { ...review, text: 'Second', time: 2, suggestions: undefined }, prepare(s, 'Prototype', ''), []);
  assert.ok(applySuggestions(s, review));
  assert.equal(designItems(s).length, 0);
  review.suggestions![0]!.selected = false;
  assert.equal(applySuggestions(s, review), undefined);
  assert.equal(designItems(s)[0]!.text, doubt.text);
  assert.equal(review.evidence, undefined);
});

test('invalid output keeps the checkpoint answer and never creates a pending batch', () => {
  const s = meeting();
  const review: Review = { action: 'Summarise', focus: '', text: 'Readable', time: 1 };
  finishReview(s, review, prepare(s, 'Summarise', ''), [requirement, { ...doubt, section: 'decisions' }]);
  assert.equal(s.reviews[0]?.text, 'Readable');
  assert.equal(review.designResult, 'invalid');
  assert.equal(review.suggestions, undefined);
  assert.deepEqual(s.decisions, []);
});

test('blanking an amendment cannot remove an item and restoring preserves document order', () => {
  const s = meeting();
  saveItem(s, 'problem', 'One');
  saveItem(s, 'problem', 'Two');
  const review: Review = { action: 'Summarise', focus: '', text: 'Review', time: 2 };
  finishReview(s, review, prepare(s, 'Summarise', ''), [{ ...requirement, section: 'problem', target: 1 }]);
  review.suggestions![0]!.text = '';
  assert.ok(applySuggestions(s, review));
  assert.equal(s.design?.length, 2);
  saveItem(s, 'problem', '', designItems(s)[0]);
  restoreDesign(s, 2);
  assert.deepEqual(designItems(s).map(i => i.text), ['One', 'Two']);
});
