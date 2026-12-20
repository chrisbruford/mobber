import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { speechRoot, workerPath } from './setup.ts';

function startWorker() {
  const child = spawn(workerPath, [], { cwd: speechRoot, stdio: ['pipe','pipe','inherit'] });
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  child.stdin.on('error', () => child.kill());
  child.on('error', () => child.stdout.destroy());
  child.on('close', () => { if (worker?.child === child) worker = undefined; });
  return { child, lines, session: '', speakers: new Set<string>() };
}

let worker: ReturnType<typeof startWorker> | undefined;
let busy = false;

export function introducedSpeakers(session: string) {
  return worker?.session === session ? [...worker.speakers] : [];
}

export async function transcribe(session: string, samples: Buffer, introduce?: string, call = false) {
  if (busy) throw Error('Speech is busy. Use one operator tab.');
  busy = true;
  const { child, lines } = worker ??= startWorker();
  const timeout = setTimeout(() => child.kill(), 90000);
  try {
    child.stdin.write([call ? session + ':call' : session, introduce, samples.toString('base64')].filter(Boolean).join(' ') + '\n');
    const line = await lines.next();
    if (line.done) throw Error('Speech stopped.');
    const result = JSON.parse(line.value);
    if (worker.session !== session) {
      worker.speakers.clear();
      worker.session = session;
    }
    if (introduce && result.introduced === introduce) worker.speakers.add(introduce);
    return { ...result, active: introducedSpeakers(session) };
  } catch {
    child.kill();
    worker = undefined;
    throw Error('Speech unavailable. Check recording setup and the terminal for details.');
  } finally {
    clearTimeout(timeout);
    busy = false;
  }
}
