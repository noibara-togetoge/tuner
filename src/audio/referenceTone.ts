import { InstrumentId } from '../data/instruments';

let playbackCtx: AudioContext | null = null;
let currentSource: AudioBufferSourceNode | null = null;

function getPlaybackContext(): AudioContext {
  if (!playbackCtx || playbackCtx.state === 'closed') {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext })
        .webkitAudioContext;
    playbackCtx = new AudioCtx();
  }
  if (playbackCtx.state === 'suspended') {
    void playbackCtx.resume();
  }
  return playbackCtx;
}

/**
 * Play a realistic plucked-string reference tone using Karplus-Strong synthesis
 * calibrated to the exact target frequency (Hz).
 */
export function playReferenceTone(
  frequency: number,
  instrument: InstrumentId = 'guitar',
  durationSec = 2.4
): void {
  if (!Number.isFinite(frequency) || frequency < 20 || frequency > 2000) return;

  const ctx = getPlaybackContext();
  if (currentSource) {
    try {
      currentSource.stop();
    } catch {
      // Ignore already stopped
    }
    currentSource.disconnect();
    currentSource = null;
  }

  const sampleRate = ctx.sampleRate;
  const totalSamples = Math.floor(sampleRate * durationSec);
  const buffer = ctx.createBuffer(1, totalSamples, sampleRate);
  const out = buffer.getChannelData(0);

  // Exact fractional delay Karplus-Strong with allpass interpolation so pitch is exact
  const exactPeriod = sampleRate / frequency;
  const N = Math.max(2, Math.floor(exactPeriod - 0.5));
  const frac = exactPeriod - N - 0.5;
  const allpassCoeff = (1 - frac) / (1 + frac);

  // Instrument-specific decay & warmth
  const damping =
    instrument === 'bass'
      ? 0.9978
      : instrument === 'ukulele'
        ? 0.9942
        : 0.9965;

  const ring = new Float32Array(N);
  // Warm filtered burst excitation
  let prevNoise = 0;
  for (let i = 0; i < N; i++) {
    const white = Math.random() * 2 - 1;
    // Soften high frequencies for nylon (ukulele) or heavy bass strings
    const smooth = instrument === 'guitar' ? 0.55 : 0.72;
    prevNoise = prevNoise * smooth + white * (1 - smooth);
    ring[i] = prevNoise;
  }

  // Remove DC from excitation
  let mean = 0;
  for (let i = 0; i < N; i++) mean += ring[i];
  mean /= N;
  for (let i = 0; i < N; i++) ring[i] -= mean;

  let ptr = 0;
  let apPrevIn = 0;
  let apPrevOut = 0;

  for (let i = 0; i < totalSamples; i++) {
    const curr = ring[ptr];
    const next = ring[(ptr + 1) % N];
    const avg = 0.5 * (curr + next) * damping;

    // 1st-order allpass fractional delay for exact pitch accuracy
    const apOut = allpassCoeff * (avg - apPrevOut) + apPrevIn;
    apPrevIn = avg;
    apPrevOut = apOut;

    ring[ptr] = apOut;
    ptr = (ptr + 1) % N;

    // Gentle fade-in (4ms) & fade-out tail (250ms)
    const attackEnv = Math.min(1, i / (sampleRate * 0.004));
    const releaseStart = totalSamples - sampleRate * 0.25;
    const releaseEnv =
      i > releaseStart ? Math.max(0, (totalSamples - i) / (sampleRate * 0.25)) : 1;

    out[i] = curr * attackEnv * releaseEnv * 0.65;
  }

  const src = ctx.createBufferSource();
  src.buffer = buffer;

  // Slight low-end boost for bass so it's audible on small laptop/phone speakers
  const gain = ctx.createGain();
  gain.gain.value = instrument === 'bass' ? 0.9 : 0.7;

  src.connect(gain);
  gain.connect(ctx.destination);
  src.start();
  currentSource = src;
}
