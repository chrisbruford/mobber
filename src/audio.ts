import { onBeforeUnmount, onMounted, reactive, ref, shallowRef, type Ref } from 'vue';
import { recentBatches, type Batch } from './diagnostics.ts';
import { speakerId, type Session, type Turn } from './session.ts';
import { labels, newInput, take, unpack, type Mode, type Source } from './streams.ts';

export function speechText(text: string) {
  return text.replace(/\s*\[\s*(?:blank_audio|silence)\s*\]\s*/gi, ' ').trim();
}

export function useAudio(session: Ref<Session>, tour: boolean) {
  const recording = ref(false);
  const starting = ref(false);
  const pending = ref(0);
  const engine = ref('');
  const residentBytes = ref<number>();
  const batches = shallowRef<Batch[]>([]);
  const error = ref('');
  const inputs = reactive({ mic: newInput(), call: newInput() });
  const sources = ref<Source[]>(['mic']);
  const active = ref<string[]>([]);
  const sampleSeconds = ref(0);
  const introError = ref('');
  let introduction: { name: string; id: string } | undefined;
  let cancelled = false;
  let stream: MediaStream | undefined;
  let context: AudioContext | undefined;
  let mic: AudioWorkletNode | undefined;
  let controller: AbortController | undefined;
  let stalled: ReturnType<typeof setTimeout> | undefined;
  let partial = { buffer: new Uint8Array(6400), used: 0 };
  let queue = Promise.resolve();
  let offset = 0;

  onMounted(async () => {
    if (tour) return;
    try {
      const res = await fetch('/speakers', { headers: { 'x-session': session.value.id } });
      if (res.ok) active.value = await res.json();
    } catch { introError.value = 'Could not reach the local speech server.'; }
  });
  onBeforeUnmount(cancel);

  async function send(s: Session, source: Source, samples: Float32Array<ArrayBuffer>, base: number, intro?: typeof introduction) {
    const headers = new Headers({ 'x-session': s.id, 'x-mobber': '1', 'x-source': source });
    if (intro) headers.set('x-speaker', intro.id);
    const res = await fetch(intro ? '/speakers' : '/speech', { method: 'POST', body: samples, headers });
    const data = await res.json();
    if (data.active) active.value = data.active;
    if (!res.ok || data.error) throw Error(data.error || 'Could not transcribe the audio.');
    const turns: Turn[] = [];
    if (intro) {
      if (data.introduced !== intro.id) throw Error('Could not register this voice. Please try again.');
      s.names[intro.id] = intro.name;
      return turns;
    }
    engine.value = data.engine ?? '';
    residentBytes.value = data.residentBytes;
    if (data.warning) error.value = data.warning;
    for (const part of data.turns) {
      const text = speechText(part.text);
      if (!text) continue;
      const speaker = part.speaker || '';
      if (speaker && !Object.hasOwn(s.names, speaker)) {
        s.names[speaker] = 'Speaker ' + (Object.keys(s.names).length + 1);
      }
      turns.push({ speaker, time: base + part.start, text, call: source === 'call' || undefined });
    }
    return turns;
  }

  function flush(count = Infinity) {
    const intro = introduction;
    const start = offset;
    const clips = sources.value.map(source => ({ source, samples: take(inputs[source].frames, count) }));
    if (cancelled) return;
    // Parallel inputs cover the same meeting time, even though we send them serially.
    const audio = Math.max(...clips.map(c => c.samples.length)) / 16000;
    offset += audio;
    const end = offset;
    const voiced = clips.filter(c => c.samples.length >= 4000 && c.samples.some(x => Math.abs(x) > 0.003));
    if (!voiced.length) {
      if (intro) introError.value = 'No voice detected. Check the selected source and try again.';
      return;
    }
    const s = session.value;
    const ahead = pending.value;
    const queued = performance.now();
    pending.value++;
    queue = queue.then(async () => {
      const started = performance.now();
      let lost = false;
      const turns: Turn[] = [];
      for (const { source, samples } of voiced) {
        try { turns.push(...await send(s, source, samples, start, intro)); }
        catch (e) {
          lost = true;
          const message = e instanceof Error ? e.message : 'Transcription failed.';
          if (intro) introError.value = message;
          else {
            error.value = labels[source] + ' clip lost. ' + message;
            pause();
          }
        }
      }
      // Only order this window. A checkpoint may already cite earlier line numbers.
      s.turns.push(...turns.sort((a, b) => a.time - b.time));
      if (!intro && !lost) {
        const processing = (performance.now() - started) / 1000;
        batches.value = [...recentBatches(batches.value, end), {
          end, audio, ahead, processing, wait: (started - queued) / 1000, factor: processing / audio,
        }];
      }
    }).finally(() => { pending.value--; });
  }

  function finish() {
    if (partial.used >= 4) inputs.call.frames.push(new Float32Array(partial.buffer.buffer, 0, Math.floor(partial.used / 4)));
    flush();
    if (!introduction && !cancelled) session.value.seconds = offset;
    introduction = undefined;
    void context?.close();
    stream = mic = context = undefined;
    starting.value = false;
  }

  function failed(message: string) {
    if (introduction) {
      cancelled = true;
      introError.value = message;
    } else error.value = message;
    pause();
  }

  function receive(source: Source, frame: Float32Array) {
    if (!frame.length) return;
    const input = inputs[source];
    const rms = Math.sqrt(frame.reduce((a, b) => a + b * b, 0) / frame.length);
    input.levels = [...input.levels.slice(1), Math.min(1, Math.sqrt(rms * 9))];
    input.silent = rms < 0.0001 ? input.silent + 1 : 0;
    input.quiet = rms < 0.005 ? input.quiet + 1 : 0;
    input.frames.push(frame);
    if (!recording.value) return;
    const lengths = sources.value.map(key => inputs[key].frames.length);
    const count = Math.min(...lengths);
    if (Math.max(...lengths) - count > 20) return failed('Audio sources fell out of sync. Check both devices and resume.');
    if (introduction) {
      sampleSeconds.value = Math.min(10, count / 10);
      if (count >= 100) pause();
      return;
    }
    const elapsed = Math.floor(offset + count / 10);
    if (elapsed > session.value.seconds) session.value.seconds = elapsed;
    if ((count >= 100 && sources.value.every(key => inputs[key].quiet >= 3)) || count >= 180) flush(count);
    if (pending.value > 4) failed('Recording paused while transcription catches up.');
  }

  async function readCall(body: ReadableStream<Uint8Array>, signal: AbortSignal) {
    const reader = body.getReader();
    try {
      while (!signal.aborted) {
        clearTimeout(stalled);
        stalled = setTimeout(() => failed('System audio stalled. Check your output device and resume.'), 4000);
        const { done, value } = await reader.read();
        if (done || signal.aborted) break;
        for (const frame of unpack(value, partial)) {
          receive('call', frame);
          if (signal.aborted) break;
        }
      }
    } catch { /* A disconnected stream and a cancelled capture both end this read. */ }
    if (!signal.aborted) failed('System audio stopped. Check your output device and resume.');
  }

  async function start(mode: Mode, name?: string) {
    if (recording.value || starting.value || (name && (pending.value || mode === 'both'))) return;
    cancelled = false;
    sampleSeconds.value = 0;
    introError.value = '';
    if (name) {
      const existing = speakerId(session.value, active.value, name);
      introduction = { name, id: existing ?? crypto.randomUUID() };
    }
    starting.value = true;
    error.value = '';
    sources.value = mode === 'both' ? ['mic', 'call'] : [mode];
    inputs.mic = newInput();
    inputs.call = newInput();
    partial = { buffer: new Uint8Array(6400), used: 0 };
    controller = new AbortController();
    const { signal } = controller;
    try {
      if (mode !== 'call') {
        context = new AudioContext({ sampleRate: 16000 });
        await context.resume();
        signal.throwIfAborted();
        stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true } });
        signal.throwIfAborted();
        stream.getAudioTracks()[0]!.enabled = false;
        await context.audioWorklet.addModule('/mic.js');
        signal.throwIfAborted();
        mic = new AudioWorkletNode(context, 'microphone', { channelCount: 1, channelCountMode: 'explicit' });
        mic.port.onmessage = e => e.data === null ? finish() : receive('mic', e.data);
      }
      let call: Response | undefined;
      if (mode !== 'mic') {
        call = await fetch('/system-audio', { method: 'POST', signal, headers: { 'x-session': session.value.id, 'x-mobber': '1' } });
        if (!call.ok) throw Error((await call.json()).error);
        if (!call.body) throw Error('No system audio stream.');
      }
      signal.throwIfAborted();
      if (stream && context && mic) {
        const track = stream.getAudioTracks()[0]!;
        if (track.readyState === 'ended') throw Error('Microphone disconnected.');
        track.enabled = true;
        track.onended = () => failed('Microphone disconnected. Check the device and resume.');
        context.createMediaStreamSource(stream).connect(mic).connect(context.destination);
      }
      offset = session.value.seconds;
      recording.value = true;
      if (call?.body) void readCall(call.body, signal);
    } catch (e) {
      controller.abort();
      stream?.getTracks().forEach(t => t.stop());
      await context?.close();
      stream = mic = context = undefined;
      if (!cancelled) {
        const message = e instanceof Error && e.name === 'Error' ? e.message : 'Could not start audio. Check permissions and retry.';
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
    clearTimeout(stalled);
    controller?.abort();
    stream?.getTracks().forEach(t => t.stop());
    if (mic) mic.port.postMessage('flush');
    else finish();
  }

  function cancel() {
    if (controller?.signal.aborted) return;
    cancelled = true;
    controller?.abort();
    stream?.getTracks().forEach(t => t.stop());
    pause();
  }

  return { start, pause, recording, starting, pending, engine, residentBytes, batches, error, inputs, sources, active, sampleSeconds, introError, cancel };
}
