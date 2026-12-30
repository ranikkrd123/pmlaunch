// Turns the microphone into 16 kHz, 16 bit, mono pieces of 100 ms. Runs in the sound thread of the browser.
const RATE = 16000;
class Mic extends AudioWorkletProcessor {
  constructor() { super(); this.step = sampleRate / RATE; this.at = 0; this.sum = 0; this.count = 0; this.out = new Int16Array(RATE / 10); this.n = 0; this.power = 0; }
  process([input]) {
    const channel = input[0];
    if (!channel) return true;
    for (const x of channel) {
      this.sum += x; this.count += 1; this.at += 1;
      if (this.at < this.step) continue;
      this.at -= this.step;
      const v = Math.max(-1, Math.min(1, this.sum / this.count)); this.sum = 0; this.count = 0;
      this.out[this.n] = v < 0 ? v * 0x8000 : v * 0x7fff; this.n += 1; this.power += v * v;
      if (this.n === this.out.length) {
        this.port.postMessage({ pcm: this.out.buffer, level: Math.sqrt(this.power / this.n) }, [this.out.buffer]);
        this.out = new Int16Array(RATE / 10); this.n = 0; this.power = 0;
      }
    }
    return true;
  }
}
registerProcessor('mic', Mic);
