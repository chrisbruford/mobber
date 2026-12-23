import { plainText } from './design.ts';

// Shared by the server and the browser. Paths, addresses and tokens stay on the server.
export interface LinkedSource {
  id: string;
  kind: 'file' | 'folder' | 'mcp';
  name: string;
  detail: string;
  missing?: boolean;
}

// The labels come from the server that owns the tool. They are claims, so unlabelled tools start off.
export type ToolKind = 'read' | 'open' | 'unknown' | 'change';
export interface Tool { name: string; kind: ToolKind }

export interface ClaudeServer { name: string; url: string; connector: boolean; signedIn: boolean }

// Lines are the ones Claude was shown when it opened the file. Line zero refers to the whole file.
export interface Reference {
  source: string;
  location: string;
  line: number;
  item?: boolean;
  // The words of a ticket or page, as its tool returned them.
  title?: string;
  quote?: string;
  lines?: [number, string][];
}

export function toolKind(labels: { readOnly?: boolean; openWorld?: boolean; destructive?: boolean } = {}): ToolKind {
  if (labels.readOnly) return labels.destructive ? 'change' : labels.openWorld ? 'open' : 'read';
  return labels.readOnly === false || labels.destructive ? 'change' : 'unknown';
}

// Some services only have an ID that means nothing to a person.
export const longId = /^[\da-f]{8}-?([\da-f]{4}-?){3}[\da-f]{12}$/i;

export function referenceLabel(r: Reference) {
  if (r.item) return r.source + ' ' + (longId.test(r.location) ? r.title ?? 'page' : r.location);
  return (r.location === r.source ? r.source : r.source + '/' + r.location) + (r.line ? ':' + r.line : '');
}

// The name of a source, and where to find it.
export function referenceParts(r: Reference) {
  if (r.item) {
    const id = longId.test(r.location) ? '' : r.location;
    const title = r.title ?? (id || r.source);
    return { title, where: title === r.source ? 'Page' : [r.source, id !== title && id].filter(Boolean).join(' · ') };
  }
  const path = referenceLabel({ ...r, line: 0 }).split('/');
  const title = path.pop()!;
  return { title, where: [path.join('/'), r.line ? 'line ' + r.line : ''].filter(Boolean).join(' · ') || 'File' };
}

export function validReferences(value: unknown): value is Reference[] {
  return Array.isArray(value) && value.length <= 8 && value.every(r => r && typeof r.source === 'string' &&
    typeof r.location === 'string' && Number.isInteger(r.line) && r.line >= 0);
}

export function referenceList(references: Reference[] = []) {
  return references.length ? 'Sources: ' + references.map(r => plainText(referenceLabel(r))).join(', ') : '';
}
