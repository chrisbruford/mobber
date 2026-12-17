export type Source = 'mic' | 'call';
export type Mode = Source | 'both';
export const labels = { mic: 'Microphone', both: 'Mic + system audio', call: 'System audio' };

// HTTP chunks can split a float. Reassemble exactly one 100 ms worklet frame at a time.
export function* unpack(bytes: Uint8Array, partial: { buffer: Uint8Array<ArrayBuffer>; used: number }) {
  let offset = 0;
  while (offset < bytes.length) {
    const n = Math.min(bytes.length - offset, partial.buffer.length - partial.used);
    partial.buffer.set(bytes.subarray(offset, offset + n), partial.used);
    partial.used += n;
    offset += n;
    if (partial.used === partial.buffer.length) {
      const frame = new Float32Array(partial.buffer.buffer);
      partial.used = 0;
      partial.buffer = new Uint8Array(6400);
      yield frame;
    }
  }
}

export function newInput() {
  return { frames: [] as Float32Array[], levels: Array<number>(68).fill(0), silent: 0, quiet: 0 };
}

export function take(frames: Float32Array[], count: number) {
  const parts = frames.splice(0, count);
  const samples = new Float32Array(parts.reduce((n, f) => n + f.length, 0));
  let pos = 0;
  for (const f of parts) { samples.set(f, pos); pos += f.length; }
  return samples;
}
