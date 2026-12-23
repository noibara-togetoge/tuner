/**
 * AudioWorkletProcessor that collects raw microphone PCM into a ring buffer
 * and posts contiguous analysis frames (4096 or 8192 samples) at a smooth hop rate.
 */
class PitchCaptureProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = options?.processorOptions ?? {};
    this.bufferSize = opts.bufferSize === 8192 ? 8192 : 4096;
    this.hopSize = opts.hopSize ?? 1024;
    this.ring = new Float32Array(this.bufferSize);
    this.writeIndex = 0;
    this.samplesSinceEmit = 0;
    this.filled = false;

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (msg && msg.type === 'configure') {
        const nextSize = msg.bufferSize === 8192 ? 8192 : 4096;
        if (nextSize !== this.bufferSize) {
          this.bufferSize = nextSize;
          this.ring = new Float32Array(this.bufferSize);
          this.writeIndex = 0;
          this.samplesSinceEmit = 0;
          this.filled = false;
        }
        if (typeof msg.hopSize === 'number' && msg.hopSize >= 256) {
          this.hopSize = msg.hopSize;
        }
      }
    };
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const channel = input[0];
    if (!channel || channel.length === 0) return true;

    const ring = this.ring;
    const size = this.bufferSize;
    let w = this.writeIndex;

    for (let i = 0; i < channel.length; i++) {
      ring[w] = channel[i];
      w++;
      if (w >= size) {
        w = 0;
        this.filled = true;
      }
    }

    this.writeIndex = w;
    this.samplesSinceEmit += channel.length;

    if (this.filled && this.samplesSinceEmit >= this.hopSize) {
      this.samplesSinceEmit = 0;
      const frame = new Float32Array(size);
      const tailLen = size - w;
      frame.set(ring.subarray(w, size), 0);
      frame.set(ring.subarray(0, w), tailLen);
      this.port.postMessage(frame, [frame.buffer]);
    }

    return true;
  }
}

registerProcessor('pitch-capture-processor', PitchCaptureProcessor);
