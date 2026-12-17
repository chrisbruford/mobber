export const actions = {
  Summarise: 'Summarise the discussion, constraints, competing proposals and open questions.',
  Challenge: 'Rank up to three concrete risks in the design and suggest how we could test each.',
  Prototype: 'Sketch a small disposable prototype in a code block and give a test case. Never execute it.',
  'Draft ADR': 'Draft a short architecture decision record with context, status, alternatives and consequences. Mark unapproved choices as proposed.',
};

export type Action = keyof typeof actions;
export interface Turn { speaker: string; text: string; time: number; sent?: string }
export interface Review { action: Action; focus: string; text: string; time: number }
export interface Session {
  id: string;
  title: string;
  seconds: number;
  names: Record<string, string>;
  turns: Turn[];
  reviews: Review[];
  decisions: string[];
  claude?: string;
}

export function newSession(title = 'Untitled session'): Session {
  return { id: crypto.randomUUID(), title, seconds: 0, names: {}, turns: [], reviews: [], decisions: [] };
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

export function nameVoice(s: Session, turns: Turn[], name: string) {
  const id = numberedVoice(s, turns);
  if (!id) return 'This paragraph has no single numbered voice.';
  name = name.trim();
  if (!name || /^(Note|Unknown|Speaker\s+\d+)$/i.test(name)) return 'Enter a name for this person.';
  const sameName = (other: string) => other.toLowerCase() === name.toLowerCase();
  if (Object.values(s.names).some(sameName) || s.turns.some(t => sameName(speakerName(s, t)))) {
    return 'That name is already in use. Choose it below to move just this paragraph.';
  }
  // The local matcher reuses this ID when it hears the voice again.
  s.names[id] = name;
}

// Keep the original clips intact for corrections and incremental checkpoints.
export function transcriptBlocks(s: Session) {
  const blocks: { name: string; time: number; text: string; turns: Turn[] }[] = [];
  for (const turn of s.turns) {
    const name = speakerName(s, turn);
    const last = blocks.at(-1);
    if (last?.name === name && name !== 'Note' && name !== 'Unknown') {
      last.turns.push(turn);
      last.text += ' ' + turn.text;
    } else {
      blocks.push({ name, time: turn.time, text: turn.text, turns: [turn] });
    }
  }
  return blocks;
}

function line(s: Session, t: Turn, i: number) {
  return '#' + (i + 1) + ' [' + timestamp(t.time) + '] ' + speakerName(s, t) + ': ' + t.text;
}

export function prepare(s: Session, action: Action, focus: string, fresh: boolean) {
  const sent = s.turns.map((turn, i) => line(s, turn, i));
  const changes = sent.filter((text, i) => fresh || text !== s.turns[i]?.sent);
  const prompt = [
    'Session: ' + s.title,
    'Current approved decisions (complete list):\n' + (s.decisions.join('\n') || 'None'),
    'Quoted transcript. A repeated line number replaces its previous version.',
    JSON.stringify(changes),
    'Operator task: ' + actions[action], focus.trim(),
  ].join('\n\n');
  return { prompt, sent, count: changes.length, session: fresh ? undefined : s.claude };
}

export function exportNotes(s: Session) {
  return ['# ' + s.title, '## Approved decisions', ...s.decisions.map(d => '- ' + d),
    '## Checkpoints', ...s.reviews.map(r => '### ' + r.action + '\n\n' + r.focus + '\n\n' + r.text),
    '## Transcript', ...s.turns.map((t, i) => line(s, t, i))].join('\n\n');
}

export interface Slide { title: string; heading: string; text: string; approved: boolean }
