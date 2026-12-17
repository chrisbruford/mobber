"""Fetch pinned Core ML exports from the Mobber root. --all includes comparison models."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path('.mobber/models')
REPOS = {
    'nemotron': ('nemotron-3-diarization-coreml', '25a90f97f254428d4b30374b76af9c74fdee8327', 'monolithic/v2/'),
    'nano': ('cohere-transcribe-2.0-nano-coreml', '79acae34e5ca9a7f6c21615788db8fd67305423e', 'q8/'),
    'ultra': ('parakeet-ultra-coreml', '95eaa59a39d4394f047a4dc5cce480388a60d1b6', ''),
    'cohere': ('cohere-transcribe-2.0-coreml', '3f6bb6d6f043ce1b3f642a1e879f3aea01ece01c', 'f16/'),
}
COHERE = ('cohere_alignment_head.mlmodelc/', 'cohere_cross_kv.mlmodelc/',
          'cohere_decoder_cache_external_v4.mlmodelc/', 'cohere_encoder_v3.mlmodelc/')


def download(url, dest):
    dest.parent.mkdir(parents=True, exist_ok=True)
    subprocess.run(['curl', '-fsSL', '--retry', '3', '--retry-delay', '2', '--speed-limit', '1024',
                    '--speed-time', '60', url, '-o', str(dest)], check=True)


def fetch(model):
    repo, revision, prefix = REPOS[model]
    manifest = ROOT / (repo + '.json')
    if not manifest.exists() or json.loads(manifest.read_text())['sha'] != revision:
        temp = manifest.with_suffix('.part')
        download(f'https://huggingface.co/api/models/FluidInference/{repo}/revision/{revision}?blobs=true', temp)
        if json.loads(temp.read_text())['sha'] != revision:
            raise ValueError(f'Unexpected revision for {model}')
        temp.replace(manifest)
    info = json.loads(manifest.read_text())

    def asset(entry):
        source = entry['rfilename']
        name = source.removeprefix(prefix)
        if not source.startswith(prefix) and source != 'learnable_sil_emb.bin':
            return
        if model == 'nemotron':
            if not name.startswith('Nemotron3Diarizer_fast32.mlmodelc/') and name != 'learnable_sil_emb.bin':
                return
        elif model == 'ultra':
            if '.mlmodelc/' not in name and not name.endswith('.json'):
                return
        elif not name.startswith(COHERE) and name not in ('vocab.json', 'alignment_tokenizer.json'):
            return
        if '..' in Path(name).parts or Path(name).is_absolute():
            raise ValueError(name)
        dest = ROOT / model / name
        temp = dest.with_name(dest.name + '.part')
        path = dest if dest.exists() else temp
        if path == temp:
            download(f'https://huggingface.co/FluidInference/{repo}/resolve/{revision}/{source}', path)
        if 'lfs' in entry:
            h, expected = hashlib.sha256(), entry['lfs']['sha256']
        else:
            h, expected = hashlib.sha1(f"blob {entry['size']}\0".encode()), entry['blobId']
        with path.open('rb') as stream:
            for data in iter(lambda: stream.read(2**20), b''):
                h.update(data)
        if h.hexdigest() != expected:
            raise ValueError(f'Bad checksum: {path}')
        if path == temp:
            path.replace(dest)

    with concurrent.futures.ThreadPoolExecutor(5) as pool:
        list(pool.map(asset, info['siblings']))
    print('Verified', model, flush=True)


if __name__ == '__main__':
    if '--all' in sys.argv:
        for model in REPOS:
            fetch(model)
    elif 'MOBBER_WHISPER_MODEL' not in os.environ:
        fetch('cohere')
        fetch('nemotron')
