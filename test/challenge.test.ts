import assert from 'node:assert/strict';
import test from 'node:test';
import { claudeArgs } from '../claude.ts';
import { boardFor } from '../src/board.ts';
import { designItems, exportDesign, maxItemLength, restoreDesign } from '../src/design.ts';
import { exportNotes, finishReview, newSession, prepare, type Review } from '../src/session.ts';
import { addChallenge, challengePrompt, headline, parseChallenges, reviewText } from '../src/challenge.ts';

const duplicate = { risk: 'Replay could send duplicate invoices.', test: 'Crash after sending.', question: 'How will Billing detect duplicates?' };
const missed = { risk: 'An event could be lost.', test: 'Replay after an outage.', question: 'How long can we replay?' };
function response(): Review {
  return { action: 'Challenge', time: 42, text: 'Consider recovery.', focus: '', challenges: [duplicate, missed] };
}

test('only Challenge requests ask for ranked risks with tests and open questions', () => {
  const args = claudeArgs('prior', true);
  const schema = JSON.parse(args[args.indexOf('--json-schema') + 1]!);
  assert.ok(schema.required.includes('challenges'));
  assert.equal(schema.properties.challenges.maxItems, 3);
  assert.deepEqual(schema.properties.challenges.items.required, ['risk', 'detail', 'test', 'question']);
  assert.deepEqual(args.slice(-2), ['--resume', 'prior']);
  const normal = claudeArgs('prior');
  assert.equal(JSON.parse(normal[normal.indexOf('--json-schema') + 1]!).properties.challenges, undefined);
  assert.deepEqual(parseChallenges([{ ...duplicate, dismissed: true, sources: [9] }]), [duplicate]);
  for (const invalid of [null, [], [null], [duplicate, {}], [{ ...duplicate, risk: ' ' }],
    [{ ...duplicate, question: 42 }], [{ ...duplicate, detail: 42 }], [{ ...missed, test: 'a'.repeat(maxItemLength + 1) }], Array(4).fill(missed)]) {
    assert.equal(parseChallenges(invalid), undefined);
  }
});

test('the heading is one short sentence, and the explanation follows it on the projector, in exports and in a follow-up', () => {
  const detail = 'Billing charges first. A crash then repeats the charge.';
  const [item] = parseChallenges([{ ...duplicate, detail: ' ' + detail }])!;
  // An older challenge, or a reply that ignores the limit, holds everything in the risk.
  const older = { ...duplicate, risk: duplicate.risk + ' ' + detail };
  for (const challenge of [item!, older]) {
    assert.deepEqual(headline(challenge), { title: duplicate.risk, detail });
    const review = { ...response(), challenges: [challenge] };
    for (const text of [reviewText(review), reviewText(review, true)]) assert.ok(text.includes('**' + duplicate.risk + '**\n\n' + detail + '\n\n' + duplicate.question));
    assert.match(challengePrompt(challenge), /“Replay could send duplicate invoices\. Billing charges first\. A crash then repeats the charge\.”/);
  }
  assert.deepEqual(headline(missed), { title: missed.risk, detail: '' });
});

test('saving edited risks and questions adds independent revisions without approving decisions or changing the answer', () => {
  const session = newSession();
  const review = response();
  finishReview(session, review, prepare(session, 'Challenge', ''), []);
  const original = reviewText(review);
  assert.equal(boardFor(session).risks.length, 0);
  assert.ok(addChallenge(session, review, 0, 'risks', '   '));
  assert.equal(session.design?.length ?? 0, 0);
  assert.equal(addChallenge(session, review, 0, 'risks', 'Double billing during replay.'), undefined);
  assert.ok(addChallenge(session, review, 1, 'risks', 'Double billing during replay.'));
  assert.equal(review.challengeState?.[1], undefined);
  assert.equal(addChallenge(session, review, 1, 'questions', missed.question), undefined);
  assert.deepEqual(boardFor(session).risks, ['Double billing during replay.']);
  assert.deepEqual(boardFor(session).questions, [missed.question]);
  assert.deepEqual(review.challengeState, { 0: { risks: 1 }, 1: { questions: 2 } });
  assert.equal(session.design?.length, 2);
  assert.deepEqual(designItems(session).map(i => i.sources), [[], []]);
  assert.deepEqual(session.decisions, []);
  assert.equal(reviewText(review), original);
  restoreDesign(session, 0);
  assert.deepEqual(designItems(session), []);
  assert.equal(reviewText(review), original);
});

test('dismissal survives reload, leaves the original in History and the full export, and hides it from a new slide', () => {
  const s = newSession();
  const r = response();
  r.challengeState = { 0: { dismissed: true } };
  s.reviews.push(r);
  const saved: Review = JSON.parse(JSON.stringify(s)).reviews[0];
  assert.doesNotMatch(reviewText(saved, true), /duplicate|Crash/);
  assert.match(reviewText(saved, true), /lost/);
  for (const text of [reviewText(saved), exportNotes(s)]) {
    assert.match(text, /duplicate invoices/);
    assert.match(text, /Crash after sending/);
    assert.match(text, /How will Billing detect duplicates/);
  }
  assert.doesNotMatch(exportDesign(s), /duplicate invoices/);
  assert.doesNotMatch(prepare(s, 'Checkpoint', '').prompt, /duplicate invoices/);
  assert.match(challengePrompt(duplicate), /duplicate invoices/);
  assert.doesNotMatch(challengePrompt(duplicate), /event could be lost/);
  const legacy: Review = { action: 'Challenge', time: 123, text: '**Original Markdown**', focus: '' };
  assert.equal(reviewText(legacy), legacy.text);
});
