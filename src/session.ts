import type { ClaudeModel } from './models.ts';
import { canOffer, excerptParts, rejected, validPair, type Candidate, type Corrections, type Rule } from './corrections.ts';
import { commitDesign, designItems, designMarkdown, parseSuggestions, plainText, type Revision, type Suggestion } from './design.ts';
import type { Reference } from './linked.ts';
import { reviewText, type Challenge, type ChallengeState } from './challenge.ts';

export const actions = {
  Briefing: 'Prepare the room before it starts. Read the linked sources, then summarise the current design, the constraints, past decisions and the gaps, in at most 200 words. End with the first question to discuss. Propose supported design updates separately. A past decision in a source is not an approved decision in this session.',
  Checkpoint: 'Bring the room up to date in at most three short bullets and 60 words total. Cover what changed since the last checkpoint, any contradiction and the single most useful question to discuss next. Skip speaker-by-speaker recaps. Propose supported design updates separately. Do not infer agreement.',
  'Ask Claude': 'Answer the operator’s question using the current design and discussion. Treat explored alternatives as proposals.',
  Summarise: 'Summarise the discussion, constraints, competing proposals and open questions.',
  Challenge: 'Rank up to three concrete risks in the design and suggest how we could test each.',
  Prototype: 'Sketch a small disposable prototype in a code block and give a test case. Never execute it.',
  'Draft ADR': 'Draft a short architecture decision record with context, status, alternatives and consequences. Mark unapproved choices as proposed.',
};

export type Action = keyof typeof actions;
export interface Turn { speaker: string; text: string; time: number; call?: boolean; sent?: string; original?: string }
export interface Review {
  action: Action;
  focus: string;
  text: string;
  time: number;
  challenges?: Challenge[];
  challengeState?: Record<number, ChallengeState>;
  suggestions?: Suggestion[];
  designResult?: 'invalid' | 'unchanged' | 'discarded' | number;
  evidence?: Record<number, string>;
  references?: Reference[];
  opened?: string[];
  notices?: string[];
  unverified?: number;
}
export interface Session {
  id: string;
  title: string;
  topic?: string;
  seconds: number;
  names: Record<string, string>;
  turns: Turn[];
  reviews: Review[];
  decisions: string[];
  design?: Revision[];
  claude?: string;
  askModel?: ClaudeModel;
  checkpointModel?: ClaudeModel;
  omittedLines?: number[];
  corrections?: Corrections;
  // IDs of the saved sources that Claude can read in this session.
  linked?: string[];
}

export function newSession(title = 'Untitled session', linked?: string[]): Session {
  return { id: crypto.randomUUID(), title, seconds: 0, names: {}, turns: [], reviews: [], decisions: [],
    ...(linked?.length ? { linked: [...linked] } : {}) };
}

export function editTurn(turn: Turn, text: string) {
  if (turn.text === text) return;
  turn.original ??= turn.text;
  turn.text = text;
}

export function applyCorrection(s: Session, item: Candidate, rules: Rule[], replacement: string, selected?: number[]) {
  if (!canOffer(s,item,rules) || !validPair(item.from,replacement) ||
      rejected(item.target,item.from,replacement,rules)) return false;
  const pieces = excerptParts(item);
  const indices = selected ?? (pieces.length === 2 ? [0] : []);
  if (!indices.length || indices.some(i => !Number.isInteger(i) || i < 0 || i >= pieces.length-1)) return false;
  const text = pieces.reduce((s,part,i) => s + (indices.includes(i-1) ? replacement : item.from) + part);
  editTurn(s.turns[item.line-1]!,text);
  return true;
}

export function timestamp(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
    .map(n => String(n).padStart(2, '0')).join(':');
}

export function speakerName(s: Session, turn: Turn) {
  return Object.hasOwn(s.names, turn.speaker) ? s.names[turn.speaker]! : turn.speaker || 'Unknown';
}

export function speakerId(s: Session, active: string[], name: string) {
  // A renamed voice can share a name with an active introduction.
  return [...active, ...Object.keys(s.names)].find(id => s.names[id] === name);
}

export function assignSpeaker(s: Session, active: string[], turns: Turn[], name: string) {
  const speaker = speakerId(s, active, name) ?? name;
  for (const turn of turns) turn.speaker = speaker;
}

export function numberedVoice(s: Session, turns: Turn[]) {
  const id = turns[0]?.speaker;
  return id && /^Speaker \d+$/.test(s.names[id] ?? '') && turns.every(t => t.speaker === id) ? id : undefined;
}

export function validSpeakerName(name: string) {
  return !!name && !/^(Note|Unknown|Speaker\s+\d+)$/i.test(name);
}

export function nameVoice(s: Session, turns: Turn[], name: string, confirmed?: string) {
  const id = numberedVoice(s, turns);
  if (!id) return 'This paragraph has no single numbered voice.';
  name = name.trim();
  if (!validSpeakerName(name)) return 'Enter a name for this person.';
  return renameVoice(s, id, name, confirmed);
}

export function renameVoice(s: Session, id: string, name: string, confirmed?: string) {
  const from = s.names[id]!;
  if (from === name) return;
  const key = name.toLowerCase();
  const existing = Object.entries(s.names).find(([other, label]) => other !== id && label.toLowerCase() === key)?.[1]
    ?? s.turns.find(t => !Object.hasOwn(s.names, t.speaker) && t.speaker.toLowerCase() === key)?.speaker;
  if (existing && existing !== confirmed) return { from, to: existing };
  // Paragraphs group by exact name, but the matcher can return either voice ID again.
  s.names[id] = existing ?? name;
}

// Keep the original clips intact for corrections and incremental checkpoints.
export function transcriptBlocks(s: Session) {
  const blocks: { name: string; time: number; text: string; turns: Turn[] }[] = [];
  for (const turn of s.turns) {
    const name = speakerName(s, turn);
    const last = blocks.at(-1);
    if (last?.name === name && !!last.turns[0]?.call === !!turn.call && name !== 'Note' && name !== 'Unknown') {
      last.turns.push(turn);
      last.text += ' ' + turn.text;
    } else {
      blocks.push({ name, time: turn.time, text: turn.text, turns: [turn] });
    }
  }
  return blocks;
}

export function line(s: Session, t: Turn, i: number) {
  return '#' + (i + 1) + ' [' + timestamp(t.time) + '] ' + speakerName(s, t) + ': ' + t.text;
}

export function finishReview(s: Session, review: Review, request: ReturnType<typeof prepare>, changes: unknown) {
  const suggestions = parseSuggestions(changes, request.items, request.sent.length);
  if (!suggestions || suggestions.some(c => c.sources.some(n => request.omitted.has(n)))) review.designResult = 'invalid';
  else if (suggestions.length) {
    review.suggestions = suggestions;
    review.evidence = {};
    for (const { sources } of suggestions) {
      for (const n of sources) review.evidence[n] = request.sent[n - 1]!;
    }
  } else review.designResult = 'unchanged';
  request.sent.forEach((text, i) => { s.turns[i]!.sent = text; });
  s.omittedLines = [...request.omitted];
  s.reviews.unshift(review);
}

export function changedSource(s: Session, review: Review, suggestion: Suggestion) {
  return suggestion.sources.some(n => {
    const turn = s.turns[n - 1];
    const original = review.evidence?.[n];
    return original && (!turn || line(s, turn, n - 1) !== original);
  });
}

export function dismissSuggestions(review: Review) {
  delete review.suggestions;
  delete review.evidence;
  review.designResult = 'discarded';
}

export function applySuggestions(s: Session, review: Review) {
  const selected = review.suggestions?.filter(i => i.selected) ?? [];
  if (selected.some(i => changedSource(s, review, i))) return 'A transcript source changed. Deselect that change to continue.';
  const error = commitDesign(s, review.action, selected);
  if (!error) {
    dismissSuggestions(review);
    review.designResult = s.design?.length;
  }
  return error;
}

export type Context = 'continue' | 'all' | 'design';

export function prepare(s: Session, action: Action, focus: string, context: Context = 'continue') {
  const items = designItems(s);
  const sent = s.turns.map((turn, i) => line(s, turn, i));
  // After a compact restart, some previously sent lines are absent from this conversation.
  const omitted = new Set(context === 'continue' ? s.omittedLines : []);
  const changes = sent.filter((text, i) => {
    const include = context === 'all' || text !== s.turns[i]?.sent;
    if (include) omitted.delete(i + 1);
    else if (context === 'design') omitted.add(i + 1);
    return include;
  });
  const prompt = [
    'Session: ' + s.title,
    ...(s.topic ? ['Discussing now: ' + JSON.stringify(s.topic)] : []),
    'Current working design (complete, unapproved). Item numbers apply to this checkpoint only.',
    JSON.stringify(items.map(({ section, text }, i) => ({ item: i + 1, section, text }))),
    'Current approved decisions (complete list):\n' + (s.decisions.join('\n') || 'None'),
    'Quoted transcript. A repeated line number replaces its previous version.',
    JSON.stringify(changes),
    'Operator task: ' + actions[action], focus.trim(),
  ].join('\n\n');
  return { prompt, sent, items, omitted, count: changes.length, session: context === 'continue' ? s.claude : undefined };
}

export function exportNotes(s: Session) {
  const design = designMarkdown(s, false, true);
  return ['# ' + plainText(s.title), ...(design ? ['## Working design', design] : []),
    '## Approved decisions', ...s.decisions.map(d => '- ' + plainText(d)),
    '## Checkpoints', ...s.reviews.map(r => '### ' + r.action + '\n\n' + r.focus + '\n\n' + reviewText(r)),
    '## Transcript', ...s.turns.map((t, i) => line(s, t, i))].join('\n\n');
}

export interface Slide { title: string; heading: string; text: string; approved: boolean }
