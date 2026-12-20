import test from 'node:test';
import assert from 'node:assert/strict';
import { claudeArgs, claudeModelList, correctionArgs } from '../claude.ts';
import { localIds, requestBody } from '../inference.ts';
import { cachedModels, correctionModel } from '../discovery.ts';
import { isClaudeModel, modelName } from '../src/models.ts';

const local = ['qwen3.5:9b','team/reader:7b','claude-local:latest'];
const remote = ['claude-haiku-5-5','claude-fable-5-2'];

test('Claude initialization exposes unique IDs and the resolved default for our request', () => {
  const response = {type:'control_response',response:{subtype:'success',request_id:'models',response:{
    account:{email:'private@example.invalid'},models:[
      {value:'haiku',resolvedModel:'claude-haiku-5-5'},
      {value:'default',resolvedModel:'claude-fable-5-2'},
      {value:'claude-fable-5-2'},{value:'opus'},null,{resolvedModel:'--tools'},
      {resolvedModel:'claude-bad id'},{resolvedModel:'claude-local:latest'},
    ],
  }}};
  assert.equal(claudeModelList({type:'system'}),undefined);
  assert.deepEqual(claudeModelList(response),{ids:remote,defaultId:'claude-fable-5-2'});
  response.response.response.models[1] = {value:'default',resolvedModel:'--tools'};
  assert.deepEqual(claudeModelList(response),{ids:remote});
  response.response.response.models.splice(1,1);
  assert.deepEqual(claudeModelList(response),{ids:remote});
  response.response.request_id = 'other';
  assert.equal(claudeModelList(response),undefined);
  assert.equal(modelName(remote[1]!), 'Fable 5.2');
});

test('Ollama accepts new installed tags but excludes cloud aliases and remote manifests', () => {
  const models = [...local.map(name => ({name})),{name:'x:cloud'},{name:'x:4b-cloud'},
    {name:'private:latest',remote_model:'x'},{name:'renamed:latest',remote_host:'example'},
    {name:'claude-haiku-5-5'},null,{name:'--tools:latest'},{name:'bad id:latest'}];
  assert.deepEqual(localIds({models}),local);
  assert.deepEqual(localIds({models:[]}),[]);
  assert.throws(() => localIds({}));
  assert.equal(modelName(local[1]!), 'team/reader:7b');
  assert.equal(modelName('qwen3.5:9b'),'Qwen 3.5 9B');
});

test('only discovered IDs on the requested provider can run, including for old local clients', () => {
  assert.equal(correctionModel(local,false,undefined),'qwen3.5:9b');
  assert.equal(correctionModel([],false,undefined),undefined);
  assert.equal(correctionModel(remote,true,undefined),undefined);
  for (const id of local) {
    assert.equal(correctionModel(local,false,id),id);
    assert.equal(correctionModel(remote,true,id),undefined);
    assert.equal(isClaudeModel(id),false);
  }
  for (const id of remote) {
    assert.equal(correctionModel(remote,true,id),id);
    assert.equal(correctionModel(local,false,id),undefined);
    assert.equal(isClaudeModel(id),true);
  }
  for (const bad of ['__proto__','toString','--tools','untrusted:cloud','claude-unknown',null,['claude-haiku-5-5']]) {
    assert.equal(correctionModel(local,false,bad),undefined);
    assert.equal(correctionModel(remote,true,bad),undefined);
  }
});

test('concurrent lookups share a scan, failed refresh retains the last scan and empty success replaces it', async t => {
  t.mock.timers.enable({apis:['Date'],now:1000});
  const list = {ids:remote,defaultId:'claude-haiku-5-5'};
  let scans = 0;
  const read = cachedModels(async () => {
    if (++scans === 2) throw Error('offline');
    return scans === 1 ? list : {ids:[]};
  });
  assert.deepEqual(await Promise.all([read(),read()]),[list,list]);
  assert.deepEqual(await read(),list);
  assert.equal(scans,1);
  t.mock.timers.tick(300000);
  assert.deepEqual(await read(),list);
  assert.equal(scans,2);
  assert.deepEqual(await read(true),{ids:[]},'Check again must bypass the cache after an installation');
  assert.deepEqual(await cachedModels(async () => { throw Error('offline'); })(),{ids:[]});
});

test('remote checks use a fresh tool-free call, separate from the resumed checkpoint', () => {
  const check = {lines:[{id:1,text:'Quoted data only.'}],checked:0,rules:[]};
  const body = requestBody(check,'claude-haiku-5-5')!;
  const args = correctionArgs('claude-haiku-5-5',body.messages[0]!.content,body.format);
  assert.equal(args[args.indexOf('--model')+1],'claude-haiku-5-5');
  assert.ok(args.includes('--no-session-persistence'));
  assert.ok(!args.includes('--resume') && !args.includes('--continue'));
  assert.ok(!args.join(' ').includes('Quoted data only.'));
  assert.deepEqual(JSON.parse(args[args.indexOf('--json-schema')+1]!),body.format);
  const checkpoint = claudeArgs('session',false,'claude-sonnet-5-5');
  assert.equal(checkpoint[checkpoint.indexOf('--model')+1],'claude-sonnet-5-5');
  assert.deepEqual(checkpoint.slice(-2),['--resume','session']);
  assert.ok(!claudeArgs().includes('--model'));
  for(const command of [args,checkpoint]) {
    assert.equal(command[command.indexOf('--tools')+1],'');
    for(const flag of ['--safe-mode','--restricted','--strict-mcp-config','--disable-slash-commands']) assert.ok(command.includes(flag));
  }
  assert.equal(requestBody(check,'qwen3.5:4b')!.model,'qwen3.5:4b');
});
