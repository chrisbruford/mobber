import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assetName, verified } from '../setup.ts';

test('only the requested model variants can populate the cache', () => {
  assert.equal(assetName('cohere','f16/cohere_encoder_v3.mlmodelc/weights/weight.bin'), 'cohere_encoder_v3.mlmodelc/weights/weight.bin');
  assert.equal(assetName('cohere','q8/vocab.json'), undefined);
  assert.equal(assetName('nano','q8/vocab.json'), 'vocab.json');
  assert.equal(assetName('ultra','README.md'), undefined);
  assert.equal(assetName('nemotron','learnable_sil_emb.bin'), 'learnable_sil_emb.bin');
  assert.equal(assetName('nemotron','monolithic/v2/Nemotron3Diarizer_fast32.mlmodelc/model.mil'), 'Nemotron3Diarizer_fast32.mlmodelc/model.mil');
  assert.equal(assetName('nemotron','monolithic/v2/Nemotron3Diarizer_fast16.mlmodelc/model.mil'), undefined);
  for (const path of ['../escape', '/absolute', 'nested/../escape', '%2e%2e']) {
    assert.throws(() => assetName('cohere','f16/cohere_encoder_v3.mlmodelc/' + path), /Invalid model path/);
  }
});

test('cached Git and LFS files must still match their manifest before reuse', async () => {
  const file = join(await mkdtemp(join(tmpdir(), 'mobber-asset-')), 'test');
  const git = {rfilename:'test',size:3,blobId:'f2ba8f84ab5c1bce84a7b441cb1959cfc7093b7f'};
  const lfs = {...git, lfs:{sha256:'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'}};
  assert.equal(await verified(file, git), false);
  await writeFile(file,'abc');
  assert.equal(await verified(file, git), true);
  assert.equal(await verified(file, lfs), true);
  await writeFile(file,'bad');
  assert.equal(await verified(file, git), false);
  assert.equal(await verified(file, lfs), false);
});
