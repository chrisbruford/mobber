import { onMounted, ref, type Ref } from 'vue';
import { speakerId, type Session } from './session.ts';

export function speechText(text: string) {
  return text.replace(/\s*\[\s*(?:blank_audio|silence)\s*\]\s*/gi, ' ').trim();
}

export function useAudio(session: Ref<Session>) {
  const recording = ref(false);
  const starting = ref(false);
  const pending = ref(0);
  const engine = ref('');
  const error = ref('');
  const silent = ref(false);
  const levels = ref(Array<number>(68).fill(0));
  const active = ref<string[]>([]);
  const sampleSeconds = ref(0);
  const introError = ref('');
  let introduction: { name: string; id: string } | undefined;
  let cancelled = false;
  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  let mic: AudioWorkletNode | undefined;
  let queue = Promise.resolve();
  let frames: Float32Array[] = [];
  let quiet = 0;
  let silentFrames = 0;
  let elapsed = 0;
  let offset = 0;

  onMounted(async () => {
    try {
      const res = await fetch('/speakers', { headers: { 'x-session': session.value.id } });
      if (res.ok) active.value = await res.json();
    } catch { introError.value = 'Could not reach the local speech server.'; }
  });

  async function send(s: Session, samples: Float32Array<ArrayBuffer>, base: number, intro?: typeof introduction) {
    const headers = new Headers({ 'x-session': s.id, 'x-mobber': '1' });
    if (intro) headers.set('x-speaker', intro.id);
    const res = await fetch(intro ? '/speakers' : '/speech', { method: 'POST', body: samples, headers });
    const data = await res.json();
    if (data.active) active.value = data.active;
    if (!res.ok || data.error) throw Error(data.error || 'Could not transcribe the audio.');
    if (intro) {
      if (data.introduced !== intro.id) throw Error('Could not register this voice. Please try again.');
      s.names[intro.id] = intro.name;
      return;
    }
    engine.value = data.engine ?? '';
    if (data.warning) error.value = data.warning;
    for (const part of data.turns) {
      const text = speechText(part.text);
      if (!text) continue;
      const speaker = part.speaker || '';
      if (speaker && !Object.hasOwn(s.names, speaker)) {
        s.names[speaker] = 'Speaker ' + (Object.keys(s.names).length + 1);
      }
      s.turns.push({ speaker, time: base + part.start, text });
    }
  }

  function flush() {
    const intro = introduction;
    const start = offset;
    const samples = new Float32Array(frames.reduce((n, f) => n + f.length, 0));
    let pos = 0;
    for (const f of frames) { samples.set(f, pos); pos += f.length; }
    frames = [];
    quiet = 0;
    offset += samples.length / 16000;
    if (cancelled) return;
    if (samples.length < 4000 || !samples.some(x => Math.abs(x) > 0.003)) {
      if (intro) introError.value = 'No voice detected. Check the microphone and try again.';
      return;
    }
    const s = session.value;
    pending.value++;
    queue = queue.then(() => send(s, samples, start, intro)).catch(e => {
      if (intro) { introError.value = e.message; return; }
      error.value = e.message + ' This clip was not saved.';
      pause();
    }).finally(() => { pending.value--; });
  }

  function receive(frame: Float32Array | null) {
    if (frame === null) {
      flush();
      if (!introduction) session.value.seconds = elapsed;
      introduction = undefined;
      void context?.close();
      mic = undefined;
      context = undefined;
      starting.value = false;
      return;
    }
    if (!frame.length) return;
    const rms = Math.sqrt(frame.reduce((a, b) => a + b * b, 0) / frame.length);
    levels.value = [...levels.value.slice(1), Math.min(1, Math.sqrt(rms * 9))];
    frames.push(frame);
    elapsed += frame.length / 16000;
    silentFrames = rms < 0.0001 ? silentFrames + 1 : 0;
    silent.value = silentFrames >= 50;
    if (introduction) {
      sampleSeconds.value = Math.min(10, frames.length / 10);
      if (frames.length >= 100) pause();
      return;
    }
    if (Math.floor(elapsed) > session.value.seconds) session.value.seconds = Math.floor(elapsed);
    quiet = rms < 0.005 ? quiet + 1 : 0;
    if ((frames.length >= 100 && quiet >= 3) || frames.length >= 180) flush();
    if (pending.value > 4) {
      error.value = 'Recording paused while transcription catches up.';
      pause();
    }
  }

  async function start(name?: string) {
    if (recording.value || starting.value || (name && pending.value)) return;
    cancelled = false;
    sampleSeconds.value = 0;
    introError.value = '';
    if (name) {
      const existing = speakerId(session.value, active.value, name);
      introduction = { name, id: existing ?? crypto.randomUUID() };
    }
    starting.value = true;
    error.value = '';
    silentFrames = 0;
    silent.value = false;
    try {
      context = new AudioContext({ sampleRate: 16000 });
      await context.resume();
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      await context.audioWorklet.addModule('/mic.js');
      if (cancelled) throw Error('Cancelled');
      mic = new AudioWorkletNode(context, 'microphone', { channelCount: 1, channelCountMode: 'explicit' });
      mic.port.onmessage = e => receive(e.data);
      context.createMediaStreamSource(stream).connect(mic).connect(context.destination);
      elapsed = offset = session.value.seconds;
      recording.value = true;
      stream.getAudioTracks()[0]!.onended = pause;
    } catch {
      stream?.getTracks().forEach(t => t.stop());
      await context?.close();
      if (!cancelled) {
        const message = 'Could not start audio. Check microphone permission.';
        if (introduction) introError.value = message;
        else error.value = message;
      }
      introduction = undefined;
    } finally { starting.value = false; }
  }

  function pause() {
    if (!recording.value) return;
    recording.value = false;
    starting.value = true;
    stream?.getTracks().forEach(t => t.stop());
    mic?.port.postMessage('flush');
  }

  function cancelIntro() {
    cancelled = true;
    pause();
  }

  return { start, pause, recording, starting, pending, engine, error, levels, silent, active, sampleSeconds, introError, cancelIntro };
}
