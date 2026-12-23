import { commitDesign, maxItemLength, plainText } from './design.ts';
import { referenceList, type Reference } from './linked.ts';
import type { Review, Session } from './session.ts';

export interface Challenge { risk: string; test: string; question: string; references?: Reference[] }
export type Destination = 'risks' | 'questions';
export interface ChallengeState { dismissed?: boolean; risks?: number; questions?: number }

// Only accept the three pieces of text. Dispositions belong to the operator.
export function parseChallenges(value: unknown): Challenge[] | undefined {
  if (!Array.isArray(value) || !value.length || value.length > 3) return;
  const items: Challenge[] = [];
  for (const row of value) {
    if (!row || ![row.risk, row.test, row.question].every(s =>
      typeof s === 'string' && s.trim() && s.length <= maxItemLength)) return;
    items.push({ risk: row.risk.trim(), test: row.test.trim(), question: row.question.trim() });
  }
  return items;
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
    '“' + item.risk + '”', item.test && 'Consider this test — “' + item.test + '”'].filter(Boolean).join('\n\n');
}

// Export the complete original. A new projector snapshot only includes visible challenges.
export function reviewText(review: Review, projecting = false) {
  // Source names and paths stay off the projector.
  const cited = (references?: Reference[]) => projecting ? '' : referenceList(references);
  if (!review.challenges) {
    return projecting && review.challengeState?.[0]?.dismissed ? '' : [review.text, cited(review.references)].filter(Boolean).join('\n\n');
  }
  const visible = review.challenges.filter((_, i) => !projecting || !review.challengeState?.[i]?.dismissed);
  const intro = visible.length === review.challenges.length ? review.text : '';
  return [intro, intro && cited(review.references), ...visible.map(item =>
    ['**' + plainText(item.risk) + '**', plainText(item.question), '**Test** — ' + plainText(item.test), cited(item.references)]
      .filter(Boolean).join('\n\n')
  )].filter(Boolean).join('\n\n');
}
