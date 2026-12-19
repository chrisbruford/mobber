import test from 'node:test';
import assert from 'node:assert/strict';
import { claudeArgs, correctionArgs } from '../claude.ts';
import { requestBody } from '../inference.ts';
import { claudeModels, correctionModel, defaultModel, isClaudeModel, localModels } from '../src/models.ts';

test('each model is accepted only on its own route and the default stays local', () => {
  assert.ok(Object.hasOwn(localModels,defaultModel));
  for (const id of Object.keys(localModels)) {
    assert.equal(correctionModel(false,id),id);
    assert.equal(correctionModel(true,id),undefined);
  }
  for (const id of Object.keys(claudeModels)) {
    assert.equal(correctionModel(true,id),id);
    assert.equal(correctionModel(false,id),undefined);
  }
});

test('old local clients use 9B, remote checks need a separate route and a known Claude model', () => {
  assert.equal(correctionModel(false,undefined),'qwen3.5:9b');
  assert.equal(correctionModel(true,undefined),undefined);
  for (const bad of ['__proto__','toString','--tools','untrusted:cloud',null,['claude-haiku-5-5']]) {
    assert.equal(correctionModel(false,bad),undefined);
    assert.equal(correctionModel(true,bad),undefined);
    assert.equal(isClaudeModel(bad),false);
  }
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
