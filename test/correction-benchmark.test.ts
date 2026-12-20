import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { exportNotes, newSession } from '../src/session.ts';
import { checkWindow, parseTranscript, replay, score } from './correction-benchmark.ts';

const notes = newSession('Private title');
notes.turns = [
  {time:4, speaker:'Avery', text:'Check the cue, then the cue.'},
  {time:59, speaker:'Sam', text:'The queue is empty.'},
  {time:60, speaker:'Avery', text:'Wait for my cue.'},
  {time:181, speaker:'Sam', text:'Use the blew switch.'},
];
const turns = parseTranscript(exportNotes(notes).replaceAll('\n','\r\n'));

test('import rejects missing, renumbered, multiline or out-of-order turns', () => {
  const text = exportNotes(notes);
  assert.deepEqual(turns,notes.turns.map(({time,text}) => ({time,text})));
  for (const bad of ['', '## Transcript', text.replace('#2','#3'),text+'\nmore',text.replace('00:01:00','00:00:58')]) {
    assert.throws(() => parseTranscript(bad));
  }
});

const cue = {line:1,from:'cue',to:'queue',source:2};
const wait = {...cue,line:3};
const blue = {line:4,from:'blew',to:'blue',source:null};

test('replay checks each active minute, without answers, names, future lines or feedback', async () => {
  const windows: number[][] = [];
  const run = await replay(turns,async check => {
    assert.deepEqual(check.rules,[]);
    assert.equal(check.focus,undefined);
    assert.deepEqual(check.lines[0],{id:1,text:'Check the cue, then the cue.'});
    windows.push([check.checked,...check.lines.map(l => l.id)]);
    return [cue,blue];
  });
  assert.deepEqual(windows,[[0,1,2],[2,1,2,3],[3,1,2,3,4]]);
  assert.deepEqual(run.suggestions,[cue,blue]);
  assert.equal(run.times.length,3);
  await assert.rejects(replay(turns,async () => { throw Error('unavailable'); }),/unavailable/);
});

test('judges occurrences individually, including equivalent quotes, leaving unknowns for review', () => {
  const labels = [
    {...cue,occurrence:1,status:'confirmed'},
    {...cue,occurrence:2,status:'uncertain'},
    {...wait,status:'rejected'},
    {...blue,status:'inferred'},
    {line:2,from:'empty',to:'full',status:'confirmed'},
  ];
  assert.deepEqual(score(turns,labels,[cue,wait,blue]),{tp:1,fp:1,fn:1,unjudged:2});
  assert.deepEqual(score(turns,labels,[{...cue,from:'Check the cue',to:'Check the queue'}]),
    {tp:1,fp:0,fn:1,unjudged:0});
  assert.deepEqual(score(turns,[],[blue]),{tp:0,fp:0,fn:0,unjudged:1});
});

test('rejects ambiguous, mismatched, duplicate and conflicting labels', () => {
  const yes = {...wait,status:'confirmed'};
  for (const invalid of [[{...yes,line:1}], [{...yes,line:50}], [{...yes,from:'cu'}],
    [{...yes,occurrence:2}], [{...yes,status:'maybe'}], [yes,yes], [yes,{...yes,to:'Q'}],
    [yes,{...yes,status:'rejected'}]]) {
    assert.throws(() => score(turns,invalid,[]));
  }
});

test('private cases can be rescored offline and compared across meetings without overwriting history', t => {
  const home = mkdtempSync(join(tmpdir(),'benchmark-'));
  t.after(() => rmSync(home,{recursive:true}));
  const file = join(home,'notes.md');
  writeFileSync(file,exportNotes(notes));
  function cli(status: number, ...args: string[]) {
    const result = spawnSync(process.execPath,['test/correction-benchmark.ts',...args],
      {env:{HOME:home,PATH:''},encoding:'utf8'});
    assert.equal(result.status,status,result.stderr);
    assert.doesNotMatch(result.stdout+result.stderr,/Avery|cue|Private title/);
    return result.stdout+result.stderr;
  }
  cli(1,'add','../outside',file);
  for (const id of ['one','two']) {
    cli(0,'add',id,file);
    const dir = join(home,'.mobber','benchmarks','corrections','cases',id);
    const key = join(dir,'labels.json');
    const result = join(dir,'runs','baseline.json');
    assert.doesNotMatch(readFileSync(join(dir,'transcript.md'),'utf8'),/Private title/);
    assert.match(cli(1,'run',id,'baseline','claude-example'),/--allow-claude/);
    assert(!existsSync(result));
    const {transcript} = JSON.parse(readFileSync(key,'utf8'));
    writeFileSync(result,JSON.stringify({transcript,model:'local:1b',times:[100,200],suggestions:[cue]}));
    assert.match(cli(0,'score',id),/unjudged: 2/);
    writeFileSync(key,JSON.stringify({transcript,labels:[{...cue,occurrence:1,status:'confirmed'}]}));
    assert.match(cli(1,'add',id,file),/already exists/);
    assert.match(cli(1,'run',id,'baseline','local:1b'),/already exists/);
  }
  const aggregated = cli(0,'score');
  assert.match(aggregated,/one,two/);
  assert.match(aggregated,/tp: 2/);
  assert.match(aggregated,/meanMs: 150/);
  const input = join(home,'.mobber','benchmarks','corrections','cases','one','transcript.md');
  writeFileSync(input,readFileSync(input,'utf8').replace('cue','other'));
  assert.match(cli(1,'check','one'),/Transcript changed/);
});

test('only local windows retry once, without accepting incomplete proposals', async t => {
  t.mock.timers.enable({apis:['setTimeout']});
  let calls = 0;
  const ask = async () => ++calls === 1 ? {state:'pressure',proposals:[cue]} : {state:'ready',proposals:[]};
  assert.equal((await checkWindow(true,ask)).state,'pressure');
  assert.equal(calls,1);
  calls = 0;
  const pending = checkWindow(false,ask);
  await Promise.resolve();
  t.mock.timers.tick(5000);
  assert.deepEqual(await pending,{state:'ready',proposals:[]});
  assert.equal(calls,2);
  const failed = checkWindow(false,async () => ({state:'unavailable'}));
  await Promise.resolve();
  t.mock.timers.tick(5000);
  assert.equal((await failed).state,'unavailable');
});
