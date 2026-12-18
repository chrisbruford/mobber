import type { Session } from './session.ts';

export interface Rule {
  kind: 'protect' | 'never' | 'prefer';
  from: string;
  to: string;
  count?: number;
}
export interface Candidate {
  line: number;
  target: string;
  from: string;
  to: string;
  source: number; // Zero means the operator supplied this term.
  evidence: string;
}
export interface Corrections {
  enabled?: boolean;
  book?: string;
  rules?: Rule[];
  dismissed?: Candidate[];
  queue?: Candidate[];
  checked?: number;
}
export const maxOptions = 6;
export interface Check {
  lines: { id: number; text: string }[];
  options: Candidate[];
}

const sensitive = /\d|n['’]t\b|\b(no|not|never|none|without|cannot|must|shall|should|will|would|could|can|may|agreed|approved|always|only|zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[a-z]+teen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million)\b/i;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
export function validTerm(s: string) {
  return s.length <= 50 && /^[\p{L}][\p{L}\d.'’+#-]*(?: [\p{L}\d.'’+#-]+){0,2}$/u.test(s);
}
export function validPair(from: string, to: string) {
  return validTerm(from) && validTerm(to) && !same(from,to) && !sensitive.test(from + ' ' + to);
}

export function learn(rules: Rule[], rule: Rule) {
  const found = rules.find(r => r.kind === rule.kind && same(r.from,rule.from) && same(r.to,rule.to));
  if (found) found.count = (found.count ?? 1) + 1;
  else rules.push({ ...rule, count: 1 });
}

// Only keep the changed words. A sentence rewrite is not a reusable spelling preference.
export function manualPair(before: string, after: string): Rule | undefined {
  const a = before.trim().split(/\s+/), b = after.trim().split(/\s+/);
  let start = 0;
  while (start < a.length && a[start] === b[start]) start++;
  while (a.length > start && b.length > start && a.at(-1) === b.at(-1)) { a.pop(); b.pop(); }
  const from = a.slice(start).join(' ').replace(/[.,!?;:]+$/, '');
  const to = b.slice(start).join(' ').replace(/[.,!?;:]+$/, '');
  if (validPair(from,to)) return { kind:'prefer',from,to };
}

function position(text: string, term: string) {
  const at = text.toLowerCase().indexOf(term.toLowerCase());
  if (at < 0 || text.toLowerCase().lastIndexOf(term.toLowerCase()) !== at) return -1;
  if (/[\p{L}\d]/u.test((text[at-1] ?? '') + (text[at+term.length] ?? ''))) return -1;
  return at;
}

function protectedSpan(target: string, from: string, term: string) {
  const start = target.indexOf(from);
  const text = target.toLowerCase();
  for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term,i+1)) {
    if (i < start + from.length && i + term.length > start &&
      !/[\p{L}\d]/u.test((text[i-1] ?? '') + (text[i+term.length] ?? ''))) return true;
  }
  return false;
}

export function canOffer(s: Session, c: Candidate, rules: Rule[]) {
  const { line, target, from, to, source, evidence } = c;
  const at = position(target,from);
  if (s.turns[line-1]?.text !== target || at < 0 || target.slice(at,at+from.length) !== from || !validPair(from,to)) return false;
  if (source && (line === source || s.turns[source-1]?.text !== evidence || !evidence.includes(to) ||
      target.toLowerCase().includes(to.toLowerCase()))) return false;
  if (!source && !rules.some(r => r.kind === 'prefer' && same(r.from,from) && same(r.to,to) ||
    r.kind === 'protect' && same(r.from,to))) return false;
  if (rules.some(r => r.kind === 'protect' && r.from && protectedSpan(target,from,r.from.toLowerCase()) ||
      r.kind === 'never' && same(from,r.from) && same(to,r.to))) return false;
  return !s.corrections?.dismissed?.some(d => d.line === line && d.target === target && same(d.from,from) && same(d.to,to));
}

// A small English sound-alike key. Only propose words actually present in the evidence.
function sound(term: string) {
  return term.toLowerCase().replace(/[- ]/g,'').replace(/^wr/,'r').replace(/igh/g,'i')
    .replace(/ph/g,'f').replace(/qu/g,'k').replace(/c(?=[eiy])/g,'s').replace(/c/g,'k')
    .replace(/([a-z])\1+/g,'$1').replace(/[aeiouy]/g,'');
}
function similar(from: string, to: string) {
  if (same(from,to) || Math.abs(from.length-to.length)>3) return false;
  if (/^[A-Z]{3,}$/.test(to) && !/^[A-Z]{3,}$/.test(from)) return false;
  if (from.length < 5 && to.length > from.length+1 && !/^cue$/i.test(from)) return false;
  const a = sound(from), b = sound(to);
  if (a === b && /^(cue|queue|right|write)$/i.test(from)) return true;
  if (a === b && a.length >= 3 && /[aeiou]/i.test(from[0]!) === /[aeiou]/i.test(to[0]!)) return true;
  // Joined and split compounds can differ by one consonant at the boundary.
  if (from.includes(' ') && a.length >= 5 && b.length === a.length + 1 &&
      [...b].some((_,i) => b.slice(0,i) + b.slice(i+1) === a)) return true;
  if (from.length !== to.length || !(to.length >= 6 || /^[A-Z]{3,}$/.test(to))) return false;
  return [...from.toLowerCase()].filter((c,i) => c !== to.toLowerCase()[i]).length === 1;
}

export function buildCheck(s: Session, rules: Rule[], checked: number): Check {
  const lines: Check['lines'] = [], options: Candidate[] = [];
  const latest = s.turns.at(-1)?.time ?? 0;
  let size = 0;
  for (let i = s.turns.length-1; i >= 0 && lines.length < 48; i--) {
    const turn = s.turns[i]!;
    if (turn.time < latest-180) break;
    if (turn.text.length > 1200) continue;
    if (size + turn.text.length > 5400) break;
    lines.unshift({ id:i+1, text:turn.text });
    size += turn.text.length;
  }
  const counts = new Map<string,number>();
  const vocabulary = new Map<string,number>();
  for (const rule of rules) if (rule.kind === 'protect') vocabulary.set(rule.from,0);
  const words = lines.map(({id,text}) => {
    const list: string[] = [];
    for (const match of text.matchAll(/\b[A-Za-z][A-Za-z'-]{2,}\b/g)) {
      const word = match[0];
      if (word.includes("'")) continue;
      list.push(word);
      counts.set(word,(counts.get(word) ?? 0)+1);
      const name = /^[A-Z]/.test(word) && !/(^|[.!?])\s*$/.test(text.slice(0,match.index));
      if ((name || /[A-Z].*[A-Z]|-|^(write|queue)$/.test(word)) && vocabulary.get(word) !== 0) {
        vocabulary.set(word,id);
      }
    }
    return list;
  });
  for (let i = lines.length-1; i >= 0 && options.length < maxOptions; i--) {
    const { id:line, text:target } = lines[i]!;
    function offer(old: string, to: string, source: number) {
      if (options.length >= maxOptions || (line <= checked && source <= checked) || line === source) return;
      const at = position(target,old);
      if (at < 0) return;
      const from = target.slice(at,at+old.length);
      if (source && /^right$/i.test(from) && /^write$/i.test(to) &&
          !/^\s+(access|permissions?|privileges?|operations?|requests?|to|the|a)\b/i.test(target.slice(at+from.length))) return;
      if (source && /^cue$/i.test(from) && /\b(my|your|his|her|their)\s+$/i.test(target.slice(0,at))) return;
      const item = { line,target,from,to,source,evidence:source ? s.turns[source-1]!.text : '' };
      if (canOffer(s,item,rules) && !options.some(c => c.line === line && c.from === from && same(c.to,to))) options.push(item);
    }
    for (const r of rules) if (r.kind === 'prefer') offer(r.from,r.to,0);
    for (const [to,source] of vocabulary) {
      if (line === source || (line <= checked && source <= checked)) continue;
      const count = to.split(/[- ]/).length;
      words[i]!.forEach((word,index,list) => {
        const from = count === 1 ? word : list.slice(index,index+count).join(' ');
        if (source && /^[A-Z][a-z]+$/.test(to) &&
            (!/^[A-Z]/.test(from) || (!/^[A-Z]+$/.test(from) && counts.get(to) === 1))) return;
        if (source && /^[A-Z]/.test(from) && (counts.get(from) ?? 0) > (counts.get(to) ?? 0)) return;
        if (similar(from,to)) offer(from,to,source);
      });
    }
  }
  // If several spellings compete for one span, require an explicit dictionary preference.
  const unambiguous = options.filter(c => !options.some(other =>
    other !== c && other.line === c.line && other.from === c.from && (!other.source || c.source)));
  return {lines,options:unambiguous};
}

// A model can select an existing option, never supply an edit or a citation.
export function choices(check: Check, ids: unknown) {
  if (!Array.isArray(ids)) return [];
  const result: Candidate[] = [];
  for (const id of ids) {
    const item = Number.isInteger(id) && check.options[id-1];
    if (item && !result.some(r => r.line === item.line)) result.push(item);
    if (result.length === 3) break;
  }
  return result;
}
