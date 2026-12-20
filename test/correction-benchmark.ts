import assert, { AssertionError } from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { discoverClaude } from '../claude.ts';
import { correctionModel } from '../discovery.ts';
import { discoverLocal, infer, requestBody, stopInference } from '../inference.ts';
import { excerptParts, finishCheck, isProposal, nextCheck, validPair, type Check, type Proposal } from '../src/corrections.ts';
import { isClaudeModel } from '../src/models.ts';
import { newSession, type Turn } from '../src/session.ts';

type Clip = Pick<Turn,'time'|'text'>;
type Edit = Omit<Proposal,'source'>;
type Label = Edit & { occurrence?: number; status: string };

export function parseTranscript(notes: string): Clip[] {
  const parts = notes.split(/^## Transcript\r?$/m);
  assert(parts.length === 2 && parts[1]!.trim(), 'Expected one non-empty ## Transcript section.');
  let previous = 0;
  return parts[1]!.split(/\r?\n/).filter(l => l.trim()).map((line,i) => {
    const m = /^#(\d+) \[(\d+):([0-5]\d):([0-5]\d)\] [^:]+: (.+)$/.exec(line);
    assert(m && Number(m[1]) === i+1 && m[5]!.trim(), 'Expected one numbered turn at #' + (i+1));
    const time = Number(m[2])*3600 + Number(m[3])*60 + Number(m[4]);
    assert(Number.isSafeInteger(time) && time >= previous, 'Invalid time at #' + (i+1));
    previous = time;
    return {time,text:m[5]!};
  });
}

// A wider quote can produce the same edit. Count each selectable occurrence once.
function edits(turns: Clip[], {line,from,to}: Edit) {
  const target = turns[line-1]?.text;
  assert(Number.isSafeInteger(line) && target && typeof from === 'string' && typeof to === 'string' &&
    validPair(from,to), 'Invalid edit or missing line.');
  const parts = excerptParts({target,from});
  assert(parts.length > 1, 'No matching whole term on #' + line);
  let at = 0;
  return parts.slice(0,-1).map(part => {
    at += part.length;
    const start = at;
    at += from.length;
    return {line,start,end:at,key:line + ':' + target.slice(0,start) + to + target.slice(at)};
  });
}

export function score(turns: Clip[], labels: Label[], suggestions: Proposal[]) {
  assert(Array.isArray(labels) && Array.isArray(suggestions), 'Expected arrays of labels and suggestions.');
  const judgments = new Map<string,string>();
  const confirmed: ReturnType<typeof edits> = [];
  for (const label of labels) {
    const options = edits(turns,label);
    const n = label.occurrence === undefined && options.length === 1 ? 1 : label.occurrence;
    assert(n && Number.isSafeInteger(n) && options[n-1], 'Specify a valid 1-based occurrence on #' + label.line);
    const edit = options[n-1]!;
    assert(['confirmed','rejected','inferred','uncertain'].includes(label.status) &&
      !judgments.has(edit.key), 'Unknown status or duplicate label on #' + edit.line);
    if (label.status === 'confirmed') {
      assert(!confirmed.some(c => c.line === edit.line && c.start < edit.end && edit.start < c.end),
        'Overlapping confirmed edits on #' + edit.line);
      confirmed.push(edit);
    }
    judgments.set(edit.key,label.status);
  }
  const seen = new Set<number>();
  let tp = 0, fp = 0, unjudged = 0;
  for (const p of suggestions) {
    assert(isProposal(p) && !seen.has(p.line), 'Invalid or duplicate saved suggestion.');
    seen.add(p.line);
    for (const {key} of edits(turns,p)) {
      const status = judgments.get(key);
      if (status === 'confirmed') tp++;
      else if (status === 'rejected') fp++;
      else unjudged++;
    }
  }
  return {tp,fp,fn:confirmed.length-tp,unjudged};
}

export async function replay(turns: Clip[], ask: (input: Check) => Promise<Proposal[]>) {
  const session = newSession();
  const times: number[] = [];
  for (const [i,turn] of turns.entries()) {
    session.turns.push({...turn,speaker:''});
    const next = turns[i+1];
    if (next && Math.floor(turn.time/60) === Math.floor(next.time/60)) continue;
    const plan = nextCheck(session,[],false);
    if (!plan) continue;
    const start = performance.now();
    const proposals = await ask(plan.snapshot);
    times.push(Math.round(performance.now()-start));
    finishCheck(session,[],plan,proposals);
  }
  assert(times.length, 'No eligible transcript windows.');
  const suggestions = (session.corrections?.queue ?? []).map(({line,from,to,source}) => ({line,from,to,source}));
  return {suggestions,times};
}

const cases = join(homedir(),'.mobber','benchmarks','corrections','cases');
const slug = (id: string) => /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id);
const digest = (turns: Clip[]) => createHash('sha256').update(JSON.stringify(turns)).digest('hex');
const save = (file: string, data: string) => writeFileSync(file,data,{mode:0o600,flag:'wx'});
const json = (data: unknown) => JSON.stringify(data,null,2) + '\n';

function add(folder: string, file: string) {
  const notes = readFileSync(file,'utf8');
  const turns = parseTranscript(notes);
  mkdirSync(cases,{recursive:true,mode:0o700});
  assert(!existsSync(folder), 'Case already exists. Choose a new ID.');
  mkdirSync(folder,{mode:0o700});
  mkdirSync(join(folder,'runs'),{mode:0o700});
  save(join(folder,'transcript.md'),notes.slice(notes.search(/^## Transcript\r?$/m)));
  save(join(folder,'labels.json'),json({transcript:digest(turns),labels:[]}));
}

// A private Ollama process can release memory and restart. Never repeat a remote request.
export async function checkWindow(remote: boolean, ask: () => Promise<{state:string;proposals?:Proposal[]}>) {
  const first = await ask();
  if (remote || (first.state !== 'pressure' && first.state !== 'unavailable')) return first;
  console.warn('Local provider ' + first.state + '. Retrying the same window once in 5 seconds.');
  await new Promise(resolve => setTimeout(resolve,5000));
  return ask();
}

async function run(folder: string, turns: Clip[], name: string, id: string, allowClaude: boolean) {
  const file = join(folder,'runs',name+'.json');
  assert(!existsSync(file), 'Run already exists. Choose a new run name.');
  const remote = isClaudeModel(id);
  assert(remote === allowClaude, 'Only a Claude run requires --allow-claude. It sends meeting text remotely.');
  const {ids} = await (remote ? discoverClaude() : discoverLocal());
  const model = correctionModel(ids,remote,id);
  assert(model, 'Model unavailable. Use an exact discovered model ID.');
  const signal = new AbortController().signal;
  try {
    const result = await replay(turns,async check => {
      const body = requestBody(check,model);
      assert(body,'Invalid correction window.');
      const result = await checkWindow(remote,() => infer('benchmark',body,signal));
      assert(result.state === 'ready' && result.proposals,
        'Incomplete run. Provider ' + result.state + ' in window ending at #' + check.lines.at(-1)!.id);
      return result.proposals;
    });
    save(file,json({transcript:digest(turns),model,date:new Date(),...result}));
  } finally {
    stopInference('benchmark');
  }
}

const percent = (n: number, d: number) => d ? (100*n/d).toFixed(1)+'%' : 'n/a';

async function main([command,id,name,model,flag,...extra]: string[]) {
  const adding = command === 'add' && id && name && model === undefined;
  const running = command === 'run' && id && name && slug(name) && model && (flag === undefined || flag === '--allow-claude');
  assert(!extra.length && (id === undefined || slug(id)) && (adding || running || (command === 'check' || command === 'score') && name === undefined),
    'Usage: add ID FILE | check [ID] | run ID RUN MODEL [--allow-claude] | score [ID]');
  if (adding) add(join(cases,id),name);
  const ids = id ? [id] : existsSync(cases) ? readdirSync(cases).filter(slug).sort() : [];
  assert(ids.length,'Add a case first.');
  const totals = new Map<string,{cases:string[];tp:number;fp:number;fn:number;unjudged:number;ms:number;checks:number}>();
  for (const key of ids) {
    const folder = join(cases,key);
    const turns = parseTranscript(readFileSync(join(folder,'transcript.md'),'utf8'));
    const {transcript,labels} = JSON.parse(readFileSync(join(folder,'labels.json'),'utf8'));
    assert(transcript === digest(turns),'Transcript changed. Check the original before relabelling.');
    const {fn} = score(turns,labels,[]);
    console.log(key,turns.length,'lines,',labels.length,'labels,',fn,'confirmed occurrences');
    if (running) await run(folder,turns,name,model,!!flag);
    if (command !== 'score' && !running) continue;
    for (const file of readdirSync(join(folder,'runs')).sort()) {
      if (!file.endsWith('.json')) continue;
      const run = file.slice(0,-5);
      const result = JSON.parse(readFileSync(join(folder,'runs',file),'utf8'));
      const {times,model} = result;
      assert(slug(run) && result.transcript === transcript && typeof model === 'string' &&
        /^[a-z0-9][a-z0-9._/:-]*$/i.test(model) && Array.isArray(times) && times.length &&
        times.every(ms => Number.isSafeInteger(ms) && ms >= 0), 'Invalid or stale run in ' + key);
      const {tp,fp,fn,unjudged} = score(turns,labels,result.suggestions);
      const group = run+' '+model;
      const sum = totals.get(group) ?? {cases:[],tp:0,fp:0,fn:0,unjudged:0,ms:0,checks:0};
      sum.cases.push(key);
      sum.tp += tp;
      sum.fp += fp;
      sum.fn += fn;
      sum.unjudged += unjudged;
      sum.ms += times.reduce((a,b) => a+b,0);
      sum.checks += times.length;
      totals.set(group,sum);
    }
  }
  if (command === 'score' && !totals.size) console.log('No saved runs.');
  for (const [group,{cases,tp,fp,fn,unjudged,ms,checks}] of totals) {
    console.log(group,cases.join(','),{tp,fp,fn,unjudged,judgedPrecision:percent(tp,tp+fp),
      recall:percent(tp,tp+fn),checks,meanMs:Math.round(ms/checks)});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    await main(process.argv.slice(2));
  } catch (error) {
    // JSON syntax errors and filesystem paths can include private meeting details.
    console.error(error instanceof AssertionError ? error.message : 'Check case files, JSON syntax, permissions and provider availability.');
    process.exitCode = 1;
  }
}
