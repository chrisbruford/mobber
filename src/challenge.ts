import { commitDesign, maxItemLength, plainText } from './design.ts';
import { referenceList, type Reference } from './linked.ts';
import type { Review, Session } from './session.ts';

export interface Challenge { risk: string; detail?: string; test: string; question: string; references?: Reference[] }
export type Destination = 'risks' | 'questions';
export interface ChallengeState { dismissed?: boolean; risks?: number; questions?: number }

// Only accept the pieces of text. Dispositions belong to the operator.
export function parseChallenges(value: unknown): Challenge[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > 3) return;
  const items: Challenge[] = [];
  for (const row of value) {
    const detail = row?.detail ?? '';
    if (!row || typeof detail !== 'string' || detail.length > maxItemLength || ![row.risk, row.test, row.question].every(s =>
      typeof s === 'string' && s.trim() && s.length <= maxItemLength)) return;
    items.push({ risk: row.risk.trim(), test: row.test.trim(), question: row.question.trim(),
      ...(detail.trim() ? { detail: detail.trim() } : {}) });
  }
  return items;
}

// An older challenge holds its whole argument in risk. Only the first sentence is the heading.
export function headline({ risk, detail = '' }: Challenge) {
  const first = [...new Intl.Segmenter('en', { granularity: 'sentence' }).segment(risk)][0]?.segment ?? '';
  return { title: first.trim(), detail: (risk.slice(first.length) + ' ' + detail).trim() };
}

export function stateFor(review: Review, index: number) {
  review.challengeState ??= {};
  review.challengeState[index] ??= {};
  return review.challengeState[index];
}

export function addChallenge(s: Session, review: Review, index: number, section: Destination, text: string) {
  // These are reviewed ideas from Claude. They have no transcript citations of their own, but can cite a linked source.
  const error = commitDesign(s, 'Challenge', [{ section, text, sources: [],
    references: review.challenges?.[index]?.references, selected: true, remove: false }]);
  if (!error) stateFor(review, index)[section] = s.design!.length;
  return error;
}

export function challengePrompt(item: Challenge) {
  return [item.question, 'Explore this risk and suggest ways to reduce it.',
    '“' + [item.risk, item.detail].filter(Boolean).join(' ') + '”', item.test && 'Consider this test — “' + item.test + '”'].filter(Boolean).join('\n\n');
}

// Export the complete original. A new projector snapshot only includes visible challenges.
export function reviewText(review: Review, projecting = false) {
  if (!review.challenges) {
    return projecting && review.challengeState?.[0]?.dismissed ? '' : [review.text, referenceList(review.references)].filter(Boolean).join('\n\n');
  }
  const visible = review.challenges.filter((_, i) => !projecting || !review.challengeState?.[i]?.dismissed);
  const intro = visible.length === review.challenges.length ? review.text : '';
  return [intro, intro && referenceList(review.references), ...visible.map(item => {
    const { title, detail } = headline(item);
    return ['**' + plainText(title) + '**', plainText(detail), plainText(item.question), ['**Test** — ' + plainText(item.test), referenceList(item.references)].filter(Boolean).join('  \n')].filter(Boolean).join('\n\n');
  })].filter(Boolean).join('\n\n');
}
