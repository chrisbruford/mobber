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
  lookbacks?: Lookback[];
}
export interface Lookback { term: string; through: number; from?: string }
export type Proposal = Pick<Candidate,'line'|'from'|'to'|'source'> & {confirmed?: boolean};
export const maxCheckBytes = 5900;
export const maxRules = 16;
export interface Check {
  lines: { id: number; text: string }[];
  checked: number;
  rules: Rule[];
  focus?: string;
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
  return !found;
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

// All matching here is literal. A wider quote can still describe the same rejected edit.
function* positions(text: string, term: string) {
  if (!term) return;
  for (let i = text.indexOf(term); i >= 0; i = text.indexOf(term,i+1)) {
    if (!/[\p{L}\d]/u.test((text[i-1] ?? '') + (text[i+term.length] ?? ''))) yield i;
  }
}

export function rejected(target: string, from: string, to: string, rules: Rule[]) {
  const text = target.toLowerCase();
  const changes = new Set([...positions(target,from)].map(at =>
    (target.slice(0,at)+to+target.slice(at+from.length)).toLowerCase()));
  for (const rule of rules) {
    if (rule.kind !== 'never') continue;
    for (const at of positions(text,rule.from.toLowerCase())) {
      if (changes.has(text.slice(0,at)+rule.to.toLowerCase()+text.slice(at+rule.from.length))) return true;
    }
  }
  return false;
}

export function spelling(r: Rule) {
  return r.kind === 'protect' ? r.from : r.kind === 'prefer' ? r.to : '';
}

function preferred(rules: Rule[], from: string, to: string) {
  return rules.some(r => r.kind === 'prefer' && r.from === from && r.to === to);
}

function grounded(c: Candidate, rules: Rule[]) {
  const { line, target, from, to, source, evidence } = c;
  if (!validPair(from,to)) return false;
  const matches = [...positions(target,from)];
  const text = target.toLowerCase();
  // The excerpt and edit split on the literal phrase. Reject partial or overlapping matches.
  if (!matches.length || matches.length !== text.split(from.toLowerCase()).length-1) return false;
  if (matches.length > 1 && (source || !preferred(rules,from,to))) return false;
  if (!positions(text,to.toLowerCase()).next().done) return false;
  if (source ? line === source || positions(evidence,to).next().done : !rules.some(r => spelling(r) === to)) return false;
  for (const rule of rules) {
    if (!source && rule.kind === 'prefer' && same(rule.from,from) && !same(rule.to,to)) return false;
    if (rule.kind !== 'protect') continue;
    for (const i of positions(text,rule.from.toLowerCase())) {
      if (matches.some(at => i < at+from.length && i+rule.from.length > at)) return false;
    }
  }
  return !rejected(target,from,to,rules);
}

export function canOffer(s: Session, c: Candidate, rules: Rule[]) {
  return s.turns[c.line-1]?.text === c.target && (!c.source || s.turns[c.source-1]?.text === c.evidence) &&
    grounded(c,rules) && !s.corrections?.dismissed?.some(d =>
      d.line === c.line && d.target === c.target &&
      same(d.target.replace(d.from,() => d.to), c.target.replace(c.from,() => c.to)));
}

export function validRule(r: Rule) {
  return typeof r?.from === 'string' && typeof r.to === 'string' &&
    (r.kind === 'protect' ? validTerm(r.from) && !r.to :
      (r.kind === 'prefer' || r.kind === 'never') && validPair(r.from,r.to));
}

const encoder = new TextEncoder();
const bytes = (value: unknown) => encoder.encode(JSON.stringify(value)).length;

// A confirmed spelling starts a backwards walk. Never search for sound-alikes here.
export function buildCheck(s: Session, rules: Rule[], checked: number, past?: Lookback): Check {
  const check: Check = {lines:[], checked, rules:[]};
  if (past) check.focus = past.term;
  const latest = s.turns.at(-1)?.time ?? 0;
  let size = 0;
  for (let i = (past?.through ?? s.turns.length)-1; i >= 0 && check.lines.length < 48; i--) {
    const turn = s.turns[i]!;
    if (!past && turn.time < latest-180) break;
    if (!turn.text.trim() || turn.text.length > 1200) continue;
    const line = {id:i+1,text:turn.text};
    const cost = bytes(line)+1;
    if (cost > 4700) continue;
    if (size+cost > 4700) break;
    check.lines.unshift(line);
    size += cost;
  }

  // Prefer rules mentioned in this batch. The entire dictionary still applies at review.
  const text = check.lines.map(l => l.text).join('\n').toLowerCase();
  const priority = (r: Rule) => past && spelling(r) === past.term ? 2 :
    Number(text.includes(r.from.toLowerCase()) || !!r.to && text.includes(r.to.toLowerCase()));
  const ordered = rules.filter(validRule).reverse().sort((a,b) => priority(b)-priority(a));
  size = bytes(check);
  for (const {kind,from,to} of ordered) {
    const rule = {kind,from,to};
    const cost = bytes(rule)+1;
    if (size+cost > maxCheckBytes || check.rules.length === maxRules) break;
    check.rules.push(rule);
    size += cost;
  }
  return check;
}

export function isProposal(item: unknown): item is Proposal {
  const p = item as Proposal;
  return Number.isSafeInteger(p?.line) && p.line > 0 && Number.isSafeInteger(p.source) && p.source >= 0 &&
    typeof p.from === 'string' && typeof p.to === 'string' && p.from.length <= 50 && p.to.length <= 50;
}

// Reconstruct all quotes from the snapshot. Qwen supplies only a span and references.
export function choices(check: Check, proposals: unknown) {
  const result: Candidate[] = [];
  if (!Array.isArray(proposals)) return result;
  const lines = new Map(check.lines.map(l => [l.id,l.text]));
  for (const item of proposals) {
    if (!isProposal(item)) continue;
    const {line,from,to,source} = item;
    if (check.focus) {
      if (source !== 0 || to !== check.focus) continue;
    } else if (line <= check.checked && source <= check.checked) {
      if (source ? item.confirmed !== true : !preferred(check.rules,from,to)) continue;
    }
    const target = lines.get(line);
    const evidence = source ? lines.get(source) : '';
    if (!target || evidence === undefined || result.some(c => c.line === line)) continue;
    const candidate = {line,from,to,source,target,evidence};
    if (grounded(candidate,check.rules)) result.push(candidate);
    if (result.length === 3) break;
  }
  return result;
}

export function scheduleLookback(prefs: Corrections, rule: Rule, through: number, rules = prefs.rules ?? []) {
  const term = spelling(rule);
  if (!term || through <= 0) return;
  // If the name was already known, only the newly confirmed substitution is new evidence.
  const known = rules.some(r => same(spelling(r),term) && (r.kind === 'protect' || !same(r.from,rule.from)));
  const from = known && rule.kind === 'prefer' ? rule.from : undefined;
  if (prefs.lookbacks?.some(p => p.term === term && p.from === from)) return;
  (prefs.lookbacks ??= []).push({term,through,from});
}

// Keep the historical cursor independent of the live high-water mark. Failed requests
// leave both in place, and speech captured during inference stays eligible.
export function nextCheck(s: Session, rules: Rule[], historical: boolean, force = false) {
  const prefs = s.corrections ??= {};
  const past = historical ? prefs.lookbacks?.[0] : undefined;
  const through = past?.through ?? s.turns.length;
  const checked = force ? 0 : prefs.checked ?? 0;
  if (historical ? !past : checked >= through) return;
  const snapshot = buildCheck(s,rules,checked,past);
  if (!snapshot.lines.length || (past && !rules.some(r => spelling(r) === past.term &&
      (!past.from || (r.kind === 'prefer' && same(r.from,past.from)))))) {
    if (past) prefs.lookbacks!.shift();
    else prefs.checked = through;
    return;
  }
  return {snapshot,through};
}

export function finishCheck(s: Session, rules: Rule[], plan: {snapshot: Check; through: number}, proposals: unknown[]) {
  const prefs = s.corrections ??= {};
  const {snapshot,through} = plan;
  const past = snapshot.focus ? prefs.lookbacks?.[0] : undefined;
  if (snapshot.focus) {
    if (past?.term !== snapshot.focus || past.through !== through) return;
    past.through = snapshot.lines[0]!.id-1;
    if (!past.through) prefs.lookbacks!.shift();
  } else prefs.checked = through;
  const queue = (prefs.queue ?? []).filter(c => canOffer(s,c,rules));
  for (const c of choices(snapshot,proposals)) {
    if (past?.from && !same(c.from,past.from)) continue;
    if (!queue.some(q => q.line === c.line) && canOffer(s,c,rules)) queue.push(c);
  }
  prefs.queue = queue;
}
