import { referenceList, validReferences, type Reference } from './linked.ts';
import { speakerName, timestamp, type Session } from './session.ts';

export const sections = {
  problem: 'Problem',
  requirements: 'Requirements',
  constraints: 'Constraints',
  architecture: 'Proposed architecture',
  assumptions: 'Assumptions',
  questions: 'Open questions',
  risks: 'Risks',
};
export type Section = keyof typeof sections;
export const sectionKeys = Object.keys(sections) as Section[];
export const maxItemLength = 1200;

export interface Item {
  id: string;
  section: Section;
  text: string;
  sources: number[];
  references?: Reference[];
}
interface Change { before?: Item; after?: Item }
export interface Revision { time: number; label: string; changes: Change[] }
export interface Suggestion {
  section: Section;
  before?: Item;
  text: string;
  sources: number[];
  references?: Reference[];
  selected: boolean;
  remove: boolean;
}

// Store each edit once. Version zero is the empty document in older sessions.
export function designItems(s: Session, version = s.design?.length) {
  const items = new Map<string, Item | undefined>();
  for (const revision of s.design?.slice(0, version) ?? []) {
    for (const { before, after } of revision.changes) {
      if (after) items.set(after.id, after);
      else if (before) items.set(before.id, undefined);
    }
  }
  return [...items.values()].filter(i => i !== undefined);
}

export function exportDesign(s: Session) {
  return ['# ' + plainText(s.title), '## Working design', designMarkdown(s)].join('\n\n');
}

// Keep a reviewed point one plain-text bullet on the projector and in Markdown files.
export function plainText(text: string) {
  return text.replace(/[\r\n]+/g, ' ').replace(/[\\`*_~<>\[\]#]/g, '\\$&');
}

export function designMarkdown(s: Session, includeDecisions = true) {
  const items = designItems(s);
  const parts = sectionKeys.flatMap(key => {
    const lines = items.filter(i => i.section === key).map(i => {
      const said = i.sources.flatMap(n => s.turns[n - 1] ?? []).map(t => plainText(speakerName(s, t)) + ' ' + timestamp(t.time));
      const cited = [said.length ? 'Transcript: ' + said.join(', ') : '', referenceList(i.references)].filter(Boolean).join('. ');
      return '- ' + plainText(i.text) + (cited ? ' (' + cited + ')' : '');
    });
    return lines.length ? ['### ' + sections[key], lines.join('\n')] : [];
  });
  if (includeDecisions && s.decisions.length) {
    parts.push('### Approved decisions', s.decisions.map(d => '- ' + plainText(d)).join('\n'));
  }
  return parts.join('\n\n');
}

// Resolve one-based positions against the exact document and transcript sent with this request.
export function parseSuggestions(input: unknown, items: Item[], lines: number): Suggestion[] | undefined {
  if (!Array.isArray(input) || input.length > 24) return;
  const batch: Suggestion[] = [];
  const used = new Set<number>();
  for (const row of input) {
    if (!row || !sectionKeys.includes(row.section) || !Number.isInteger(row.target) ||
        typeof row.text !== 'string' || row.text.length > maxItemLength ||
        !Array.isArray(row.sources) || row.sources.length > 8 || !validReferences(row.references ?? []) ||
        !(row.sources.length || row.references?.length) ||
        !row.sources.every((n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= lines)) return;
    const text = row.text.trim();
    const before = items[row.target - 1];
    if (row.target === 0) {
      if (!text) return;
    } else {
      if (!before || before.section !== row.section || used.has(row.target)) return;
      used.add(row.target);
    }
    if (before?.text === text) continue;
    batch.push({ section: row.section, before, text, sources: [...new Set<number>(row.sources)],
      ...(row.references?.length ? { references: row.references } : {}), selected: true, remove: !text });
  }
  return batch;
}

function same(a?: Item, b?: Item) {
  return a?.id === b?.id && a?.text === b?.text && a?.section === b?.section &&
    a?.sources.join() === b?.sources.join() && JSON.stringify(a?.references) === JSON.stringify(b?.references);
}

export function stale(s: Suggestion, current: Item[]) {
  return !!s.before && !same(s.before, current.find(i => i.id === s.before!.id));
}

export function commitDesign(s: Session, label: string, batch: Suggestion[]) {
  const current = designItems(s);
  const changes: Change[] = [];
  for (const suggestion of batch) {
    const { before, section, sources, references } = suggestion;
    const text = suggestion.text.trim();
    if (stale(suggestion, current)) return 'An item changed since this checkpoint. Deselect that change to continue.';
    if ((!text && (!before || !suggestion.remove)) || text.length > maxItemLength) return 'Enter text for each selected item.';
    if (text === before?.text && section === before?.section) continue;
    const after = text ? { id: before?.id ?? crypto.randomUUID(), section, text, sources, ...(references?.length ? { references } : {}) } : undefined;
    changes.push({ before, after });
  }
  if (!changes.length) return 'Choose at least one change to apply.';
  const kept = current.filter(i => !changes.some(c => c.before?.id === i.id));
  const unique = new Set<string>();
  for (const item of [...kept, ...changes.flatMap(c => c.after ?? [])]) {
    const key = item.section + ':' + item.text.toLowerCase().replace(/\s+/g, ' ');
    if (unique.has(key)) return 'That item already exists in ' + sections[item.section] + '.';
    unique.add(key);
  }
  (s.design ??= []).push({ time: Date.now(), label, changes });
}

export function saveItem(s: Session, section: Section, text: string, before?: Item) {
  return commitDesign(s, 'Manual edit', [{ section, before, text, sources: before?.sources ?? [],
    references: before?.references, selected: true, remove: !text }]);
}

export function restoreDesign(s: Session, version: number) {
  if (!s.design || !Number.isInteger(version) || version < 0 || version >= s.design.length) return;
  const old = designItems(s, version);
  const current = designItems(s);
  const changes: Change[] = [];
  for (const before of current) {
    const after = old.find(i => i.id === before.id);
    if (!same(before, after)) changes.push({ before, after });
  }
  for (const after of old) {
    if (!current.some(i => i.id === after.id)) changes.push({ after });
  }
  if (changes.length) s.design.push({ time: Date.now(), label: 'Restored v' + version, changes });
}
