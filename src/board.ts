import { commitDesign, designItems, sections, type Section } from './design.ts';
import { newSession, type Session, type Slide } from './session.ts';

// Only draw explicit connections. Leave ordinary architecture notes as prose.
export function flowSteps(text: string) {
  const steps = text.split(/→|->/);
  if (steps.length < 2 || steps.length > 4) return;
  const rows = steps.map((step, i) => (i === steps.length - 1 ? step.split(',') : [step]).map(part => part.trim()));
  if (rows.some(row => row.length > 3 || row.some(node => !node || node.length > 35))) return;
  return rows;
}

export function boardFor(s: Session) {
  const items = designItems(s);
  const inSection = (key: Section) => items.filter(item => item.section === key).map(item => item.text).reverse();
  const primary = (['architecture', 'problem', 'requirements', 'constraints', 'assumptions'] as const)
    .find(key => items.some(item => item.section === key));
  const proposal = primary ? inSection(primary) : [];
  const flow = primary === 'architecture' ? proposal.map(flowSteps).find(Boolean) : undefined;
  return {
    title: s.title, topic: s.topic, version: s.design?.length ?? 0,
    checkpoint: s.reviews.find(r => r.action === 'Checkpoint')?.time,
    heading: !primary || primary === 'architecture' ? 'Current proposal' : sections[primary],
    flow, proposal: flow ? [] : proposal.slice(0, 3),
    decisions: [...s.decisions], questions: inSection('questions'), risks: inSection('risks'),
  };
}

export const roomKey = 'mobber.room';
export type Board = ReturnType<typeof boardFor> & { layout: 'Split' | 'Grid' | 'Columns'; proposalSize: number };
export type Capture = 'Recording' | 'Introducing' | 'Paused' | 'Mic off';
export type Room = { capture: Capture; seconds: number } & ({ board: Board } | { slide: Slide });

export function exampleSession() {
  const s = newSession('Account lifecycle architecture');
  s.topic = 'How does Billing recover after three days offline?';
  s.turns.push(
    { speaker: 'Asha', time: 0, text: 'The account service publishes to the event bus. Billing and CRM subscribe.' },
    { speaker: 'Tom', time: 8, text: 'We agreed on at-least-once delivery. A replay could send duplicate notifications.' },
    { speaker: 'Mina', time: 15, text: 'If Billing is offline for three days, how far back can it replay?' },
  );
  s.decisions.push('Publish lifecycle events', 'At-least-once delivery', 'Partition by account ID',
    'Version each event schema', 'Store offsets per consumer');
  const points: [Section, string, number[]][] = [
    ['problem', 'Recover missed account updates after an outage.', [3]],
    ['architecture', 'Account service → Event bus → Billing, CRM', [1]],
    ['questions', 'Who can start a replay?', []],
    ['questions', 'Where do failed events go?', []],
    ['questions', 'When do we need a snapshot?', []],
    ['questions', 'Who owns schema changes?', []],
    ['questions', 'How long can we replay?', [3]],
    ['risks', 'A replay could delay live traffic', []],
    ['risks', 'Older schemas may break CRM', []],
    ['risks', 'Missed account deletions', []],
    ['risks', 'Stale balances after recovery', []],
    ['risks', 'Duplicate notifications on replay', [2]],
  ];
  commitDesign(s, 'Example discussion', points.map(([section, text, sources]) =>
    ({ section, text, sources, selected: true, remove: false })));
  return s;
}
