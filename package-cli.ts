import { execFileSync } from 'node:child_process';
import { chmod, copyFile, cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build } from 'vite';

const { version, engines } = JSON.parse(await readFile('package.json', 'utf8'));
const outDir = await mkdtemp('.mobber/package-');
try {
  await build({ configFile: false, publicDir: false, build: { ssr: 'server.ts', target: 'node24', outDir,
    rolldownOptions: { output: { banner: '#!/usr/bin/env node' } } } });
  await chmod(outDir + '/server.js', 0o755);
  await cp('dist', outDir + '/dist', { recursive: true });
  await copyFile('speech/.build/release/MobberSpeech', outDir + '/MobberSpeech');
  await copyFile('.mobber/MobberSystemAudio', outDir + '/MobberSystemAudio');
  await copyFile('README.md', outDir + '/README.md');
  await writeFile(outDir + '/package.json', JSON.stringify({
    name: '@chrisbruford/mobber', version, engines, type: 'module', bin: { mobber: 'server.js' },
  }, null, 2));
  execFileSync('npm', ['pack', '--pack-destination', resolve('.mobber')], { cwd: outDir, stdio: 'inherit' });
} finally { await rm(outDir, { recursive: true, force: true }); }
