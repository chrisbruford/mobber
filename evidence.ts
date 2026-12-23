import { normalize } from 'node:path/posix';
import { longId, referenceLabel, type Reference } from './src/linked.ts';

export interface Origin { source: string; location: string }
interface Block {
  type?: string; id?: string; name?: string; input?: Record<string, unknown>;
  tool_use_id?: string; is_error?: boolean; content?: unknown;
}

function resultText(content: unknown): string {
  if (typeof content === 'string') return content;
  return Array.isArray(content) ? content.map(part => typeof part?.text === 'string' ? part.text : '').join('\n') : '';
}

// Tools return JSON or Markdown. Compare the words, not the escapes, marks and spacing around them.
function words(text: string) {
  return text.replace(/\\u([\da-f]{4})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16))).replace(/\\[nrt]/g, ' ')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[\\*_`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
}

// A result with BILL-42 is not evidence for BILL-4. An address often holds a long ID without its dashes.
function mentions(text: string, id: string) {
  return [id, ...(longId.test(id) ? [id.replaceAll('-', '')] : [])].some(form =>
    RegExp('(?<![\\p{L}\\p{N}])' + RegExp.escape(form) + '(?![\\p{L}\\p{N}])', 'u').test(text));
}

// Record what the tools returned in this request. Claude can only cite something found here.
export class Evidence {
  private calls = new Map<string, Block>();
  private files = new Map<string, Origin & { lines: Map<number, string> }>();
  private items = new Map<string, { input: string; text: string }[]>();
  private origin: (path: string) => Origin | undefined;
  private servers: { prefix: string; source: string }[];

  constructor(origin: (path: string) => Origin | undefined, servers: { prefix: string; source: string }[]) {
    this.origin = origin;
    this.servers = servers;
  }

  // Return a label when a tool call succeeds, for the operator's progress list.
  add(message: { message?: { content?: unknown } }): string[] {
    const content = message.message?.content;
    if (!Array.isArray(content)) return [];
    const opened: string[] = [];
    for (const block of content as Block[]) {
      if (block?.type === 'tool_use' && block.id) this.calls.set(block.id, block);
      if (block?.type !== 'tool_result' || block.is_error) continue;
      const call = this.calls.get(block.tool_use_id ?? '');
      if (!call?.name) continue;
      const text = resultText(block.content);
      if (call.name === 'Read' && typeof call.input?.file_path === 'string') {
        const origin = this.origin(call.input.file_path);
        if (!origin) continue;
        // A picture or PDF has no numbered lines, but Claude can still cite the file.
        const file = this.file(origin);
        for (const [, n, line] of text.matchAll(/^ *(\d+)\t(.*)$/gm)) file.lines.set(Number(n), line!);
        opened.push(referenceLabel({ ...origin, line: 0 }));
      }
      // Claude often reads a small folder with one search that prints every line.
      if (call.name === 'Grep' && call.input?.output_mode === 'content' && call.input['-n'] !== false) {
        const only = typeof call.input.path === 'string' ? this.origin(call.input.path) : undefined;
        for (const row of text.split('\n')) {
          const found = only ? { origin: only, match: /^(\d+)[:-](.*)$/.exec(row) } : this.searched(row);
          if (!found?.match) continue;
          this.file(found.origin).lines.set(Number(found.match[1]), found.match[2]!);
          opened.push(referenceLabel({ ...found.origin, line: 0 }));
        }
      }
      const server = this.servers.find(s => call.name!.startsWith(s.prefix));
      if (server) {
        this.items.set(server.source, [...this.items.get(server.source) ?? [], { input: words(JSON.stringify(call.input ?? {})), text: words(text) }]);
        opened.push(server.source + ' ' + call.name.slice(server.prefix.length));
      }
    }
    return [...new Set(opened)];
  }

  private file(origin: Origin) {
    const key = origin.source + '\0' + origin.location;
    const file = this.files.get(key) ?? { ...origin, lines: new Map() };
    this.files.set(key, file);
    return file;
  }

  // A row is path:line:text, or path-line-text for context. The path can hold the same marks, so try each split.
  private searched(row: string) {
    for (const mark of row.matchAll(/([:-])(?=(\d+)\1)/g)) {
      const origin = this.origin(row.slice(0, mark.index));
      if (origin) return { origin, match: /^(\d+)[:-](.*)$/.exec(row.slice(mark.index + 1)) };
    }
  }

  merge(other: Evidence) {
    for (const [key, file] of other.files) {
      const mine = this.files.get(key);
      if (mine) for (const [n, line] of file.lines) mine.lines.set(n, line);
      else this.files.set(key, file);
    }
    for (const [source, results] of other.items) this.items.set(source, [...this.items.get(source) ?? [], ...results]);
  }

  check(value: unknown): Reference[] {
    if (!Array.isArray(value)) return [];
    const kept = new Map<string, Reference>();
    for (const row of value.slice(0, 8)) {
      if (!row || typeof row.source !== 'string' || typeof row.location !== 'string' || !row.location.trim()) continue;
      const reference = this.servers.some(s => s.source === row.source) ? this.item(row.source, row.location.trim(), row.title, row.quote) :
        this.find(row.source, row.location.trim(), Number.isInteger(row.line) ? row.line : 0);
      if (reference) kept.set(JSON.stringify([reference.source, reference.location, reference.line]), reference);
    }
    return [...kept.values()];
  }

  private item(source: string, location: string, title: unknown, quote: unknown): Reference | undefined {
    const id = words(location);
    const results = this.items.get(source) ?? [];
    if (id.length < 3 || location.length > 300 || !results.some(r => mentions(r.text, id))) return;
    // Only quote results about this item, so that the words of one ticket never appear under another.
    const about = results.filter(r => mentions(r.input, id) || mentions(r.text, id));
    const seen = (value: unknown) => typeof value === 'string' && value.length <= 300 && words(value).length >= 3 &&
      about.some(r => r.text.includes(words(value))) ? value.trim() : undefined;
    const found = { title: seen(title), quote: seen(quote) };
    return { source, location, line: 0, item: true, ...(found.title ? { title: found.title } : {}), ...(found.quote ? { quote: found.quote } : {}) };
  }

  private find(source: string, location: string, line: number): Reference | undefined {
    const origin = location.startsWith('/') ? this.origin(location) : undefined;
    const paths = origin?.source === source ? [origin.location] : [location,
      ...(location.startsWith(source + '/') ? [location.slice(source.length + 1)] : []),
      // A single file is its own source, so accept its path too.
      ...(location.endsWith('/' + source) ? [source] : [])];
    const file = paths.map(path => this.files.get(source + '\0' + normalize(path))).find(Boolean);
    if (!file || line < 0 || (line && !file.lines.has(line))) return;
    const lines = line ? [line - 1, line, line + 1].flatMap((n): [number, string][] =>
      file.lines.has(n) ? [[n, file.lines.get(n)!.slice(0, 200)]] : []) : undefined;
    return { source, location: file.location, line, ...(lines ? { lines } : {}) };
  }
}
