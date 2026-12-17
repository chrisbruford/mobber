class Microphone extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = new Float32Array(1600);
    this.used = 0;
    this.port.onmessage = () => {
      this.port.postMessage(this.samples.slice(0, this.used));
      this.port.postMessage(null);
      this.stopped = true;
    };
  }
  process([input]) {
    if (this.stopped) return false;
    if (input[0]) {
      for (const sample of input[0]) {
        this.samples[this.used++] = sample;
        if (this.used === this.samples.length) {
          this.port.postMessage(this.samples);
          this.used = 0;
        }
      }
    }
    return true;
  }
}
registerProcessor('microphone', Microphone);
