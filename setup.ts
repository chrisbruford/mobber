import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { homedir, release } from 'node:os';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
export const packaged = import.meta.env?.PROD === true;
// The worker reads .mobber/models relative to its working directory.
export const speechRoot = packaged ? homedir() : import.meta.dirname;
export const workerPath = join(import.meta.dirname, packaged ? 'MobberSpeech' : 'speech/.build/release/MobberSpeech');
export const tapPath = join(import.meta.dirname, packaged ? 'MobberSystemAudio' : '.mobber/MobberSystemAudio');
const root = join(speechRoot, '.mobber/models');
const repos = {
  cohere: ['cohere-transcribe-2.0-coreml', '3f6bb6d6f043ce1b3f642a1e879f3aea01ece01c', 'f16/'],
  nemotron: ['nemotron-3-diarization-coreml', '25a90f97f254428d4b30374b76af9c74fdee8327', 'monolithic/v2/'],
  nano: ['cohere-transcribe-2.0-nano-coreml', '79acae34e5ca9a7f6c21615788db8fd67305423e', 'q8/'],
  ultra: ['parakeet-ultra-coreml', '95eaa59a39d4394f047a4dc5cce480388a60d1b6', ''],
} as const;
type Model = keyof typeof repos;
type Asset = { rfilename: string; size: number; blobId: string; lfs?: {sha256: string} };

export function assetName(model: Model, source: string) {
  const prefix = repos[model][2];
  if (model === 'nemotron' && source === 'learnable_sil_emb.bin') return source;
  if (!source.startsWith(prefix)) return;
  const name = source.slice(prefix.length);
  if (!/^[\w./-]+$/.test(name) || name.split('/').some(part => !part || part === '.' || part === '..')) {
    throw Error('Invalid model path');
  }
  if (model === 'nemotron') return name.startsWith('Nemotron3Diarizer_fast32.mlmodelc/') ? name : undefined;
  if (model === 'ultra') return name.includes('.mlmodelc/') || name.endsWith('.json') ? name : undefined;
  if (name === 'vocab.json' || name === 'alignment_tokenizer.json' ||
    /^cohere_(alignment_head|cross_kv|decoder_cache_external_v4|encoder_v3)\.mlmodelc\//.test(name)) return name;
}

export async function verified(file: string, entry: Asset) {
  if (!existsSync(file)) return false;
  const hash = entry.lfs ? createHash('sha256') : createHash('sha1').update('blob ' + entry.size + '\0');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex') === (entry.lfs ? entry.lfs.sha256 : entry.blobId);
}

async function download(url: string, file: string, check: (path: string) => Promise<boolean>) {
  await mkdir(dirname(file), { recursive:true });
  const temp = file + '.' + process.pid + '.part';
  try {
    await exec('/usr/bin/curl', ['-q', '-fsSL', '--proto', '=https', '--retry', '3', '--retry-delay', '2',
      '--speed-limit', '1024', '--speed-time', '60', url, '-o', temp]);
    if (!await check(temp)) throw Error('Model verification failed for ' + file);
    await rename(temp, file);
  } finally {
    await unlink(temp).catch(() => {});
  }
}

async function fetchModel(model: Model, progress: (message: string) => void) {
  const [repo, revision] = repos[model];
  const file = join(root, repo + '.json');
  const manifest = async (path: string): Promise<Asset[]> => {
    const data = JSON.parse(await readFile(path, 'utf8'));
    if (data.sha !== revision || !Array.isArray(data.siblings)) throw Error('Unexpected model revision');
    return data.siblings.filter((entry: Asset) => assetName(model, entry.rfilename));
  };
  progress('Checking ' + model + ' files…');
  let assets = await manifest(file).catch(() => []);
  if (!assets.length) {
    await download('https://huggingface.co/api/models/FluidInference/' + repo + '/revision/' + revision + '?blobs=true',
      file, async path => (assets = await manifest(path)).length > 0);
  }
  for (const [index, entry] of assets.entries()) {
    const dest = join(root, model, assetName(model, entry.rfilename)!);
    progress('Preparing ' + model + ' · file ' + (index + 1) + ' of ' + assets.length);
    if (!await verified(dest, entry)) {
      await download('https://huggingface.co/FluidInference/' + repo + '/resolve/' + revision + '/' + entry.rfilename,
        dest, path => verified(path, entry));
    }
  }
}

const override = process.env.MOBBER_WHISPER_MODEL;
const readyFile = join(root, override === 'medium.en' ? 'medium.ready' : override ? 'small.ready'
  : repos.cohere[1] + '-' + repos.nemotron[1] + '.ready');

async function prepareSpeech(progress: (message: string) => void) {
  if (!override) {
    await fetchModel('cohere', progress);
    await fetchModel('nemotron', progress);
  }
  progress('Preparing Whisper and SpeakerKit and testing the models…');
  const { stdout } = await exec(workerPath, ['--setup'], { cwd: speechRoot });
  if (packaged) {
    await mkdir(root, { recursive: true });
    await writeFile(readyFile, '');
  }
  progress(stdout.trim());
}

let progress = '';
let failed = false;

export function speechStatus(start = false) {
  const supported = process.platform === 'darwin' && process.arch === 'arm64' && parseInt(release()) >= 23;
  const installed = supported && existsSync(workerPath);
  const cache = join(homedir(), 'Documents/huggingface/models/argmaxinc');
  if (start && installed && !progress) {
    failed = false;
    void prepareSpeech(message => { progress = message; }).catch(error => {
      console.error(error);
      failed = true;
    }).finally(() => { progress = ''; });
  }
  // A partial download can leave directories behind. Existing source builds predate the CLI's marker.
  const ready = installed && !failed && !progress && (!packaged || existsSync(readyFile)) &&
    (!!override || (existsSync(join(root, 'cohere/vocab.json')) &&
      existsSync(join(root, 'nemotron/Nemotron3Diarizer_fast32.mlmodelc/weights/weight.bin')))) &&
    existsSync(join(cache, 'whisperkit-coreml/openai_whisper-' + (override ?? 'small.en'), 'TextDecoder.mlmodelc')) &&
    existsSync(join(cache, 'speakerkit-coreml/speaker_segmenter'));
  return { supported, installed, ready, progress, failed, whisper: !!override, systemAudio: installed && existsSync(tapPath) };
}

if (import.meta.main && !packaged) {
  if (process.argv.includes('--all')) {
    for (const model of Object.keys(repos) as Model[]) await fetchModel(model, console.log);
  } else await prepareSpeech(console.log);
}
