import { describe, it, expect } from 'vitest';
import { detectPitchYIN } from './yin';
import { centsBetween, INSTRUMENTS, midiToFrequency, matchClosestString } from '../data/instruments';

/**
 * Synthesize a realistic plucked-string harmonic tone (fundamental + overtones + slight noise)
 */
function synthHarmonicSignal(
  freq: number,
  sampleRate: number,
  length: number,
  harmonics: number[] = [1.0, 0.7, 0.45, 0.25, 0.12],
  noiseLevel = 0.005
): Float32Array {
  const buf = new Float32Array(length);
  // Deterministic LCG noise so tests are 100% reproducible
  let seed = 123456789;
  const rand = () => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return (seed / 0xffffffff) * 2 - 1;
  };

  let maxAmp = 0;
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    let v = 0;
    for (let h = 0; h < harmonics.length; h++) {
      const phaseOffset = h * 0.37;
      v += harmonics[h] * Math.sin(2 * Math.PI * freq * (h + 1) * t + phaseOffset);
    }
    v += noiseLevel * rand();
    buf[i] = v;
    if (Math.abs(v) > maxAmp) maxAmp = Math.abs(v);
  }
  const scale = 0.5 / (maxAmp || 1);
  for (let i = 0; i < length; i++) {
    buf[i] *= scale;
  }
  return buf;
}

describe('YIN High-Precision Pitch Detector', () => {
  const sampleRate = 48000;

  it('detects all 6 standard guitar strings within ±0.3 cents', () => {
    const guitar = INSTRUMENTS.guitar;
    const standard = guitar.tunings[0];

    for (const s of standard.strings) {
      const targetFreq = midiToFrequency(s.midi, 440);
      const signal = synthHarmonicSignal(targetFreq, sampleRate, guitar.windowSize);
      const result = detectPitchYIN(signal, {
        sampleRate,
        minFreq: guitar.minFreq,
        maxFreq: guitar.maxFreq,
      });

      expect(result, `Expected detection for guitar string ${s.label}`).not.toBeNull();
      const errorCents = Math.abs(centsBetween(result!.frequency, targetFreq));
      expect(errorCents, `${s.label} error was ${errorCents.toFixed(3)} cents`).toBeLessThan(0.3);
      expect(result!.clarity).toBeGreaterThan(0.95);
    }
  });

  it('detects 5-string bass including Low-B0 (30.87Hz) and E1 (41.20Hz) within ±0.3 cents', () => {
    const bass = INSTRUMENTS.bass;
    const bass5 = bass.tunings.find((t) => t.id === 'bass-5-standard')!;

    for (const s of bass5.strings) {
      const targetFreq = midiToFrequency(s.midi, 440);
      const signal = synthHarmonicSignal(targetFreq, sampleRate, bass.windowSize);
      const result = detectPitchYIN(signal, {
        sampleRate,
        minFreq: bass.minFreq,
        maxFreq: bass.maxFreq,
      });

      expect(result, `Expected detection for bass string ${s.label}`).not.toBeNull();
      const errorCents = Math.abs(centsBetween(result!.frequency, targetFreq));
      expect(errorCents, `${s.label} error was ${errorCents.toFixed(3)} cents`).toBeLessThan(0.3);
    }
  });

  it('handles weak-fundamental Bass E1 (smartphone microphone simulation) without octave error', () => {
    const bass = INSTRUMENTS.bass;
    const e1Freq = midiToFrequency(28, 440); // 41.2034 Hz
    // Fundamental is only 12% of 2nd harmonic, simulating tiny phone mic roll-off
    const signal = synthHarmonicSignal(
      e1Freq,
      sampleRate,
      bass.windowSize,
      [0.12, 1.0, 0.85, 0.55, 0.3],
      0.01
    );

    const result = detectPitchYIN(signal, {
      sampleRate,
      minFreq: bass.minFreq,
      maxFreq: bass.maxFreq,
    });

    expect(result).not.toBeNull();
    const errorCents = Math.abs(centsBetween(result!.frequency, e1Freq));
    expect(errorCents, `Weak-fundamental E1 error was ${errorCents.toFixed(3)} cents`).toBeLessThan(0.5);
  });

  it('detects all Ukulele High-G and Low-G strings within ±0.3 cents', () => {
    const uke = INSTRUMENTS.ukulele;
    for (const tuning of uke.tunings) {
      for (const s of tuning.strings) {
        const targetFreq = midiToFrequency(s.midi, 440);
        const signal = synthHarmonicSignal(targetFreq, sampleRate, uke.windowSize);
        const result = detectPitchYIN(signal, {
          sampleRate,
          minFreq: uke.minFreq,
          maxFreq: uke.maxFreq,
        });

        expect(result, `Expected detection for ukulele ${tuning.id} ${s.label}`).not.toBeNull();
        const errorCents = Math.abs(centsBetween(result!.frequency, targetFreq));
        expect(errorCents).toBeLessThan(0.3);
      }
    }
  });

  it('accurately measures small cent offsets (-17.5c, -2.3c, +3.7c, +24.2c)', () => {
    const guitar = INSTRUMENTS.guitar;
    const a2 = midiToFrequency(45, 440); // 110.00 Hz
    const offsets = [-24.2, -17.5, -2.3, 0, 3.7, 19.8];

    for (const offset of offsets) {
      const detunedFreq = a2 * Math.pow(2, offset / 1200);
      const signal = synthHarmonicSignal(detunedFreq, sampleRate, guitar.windowSize);
      const result = detectPitchYIN(signal, {
        sampleRate,
        minFreq: guitar.minFreq,
        maxFreq: guitar.maxFreq,
      });

      expect(result).not.toBeNull();
      const measuredOffset = centsBetween(result!.frequency, a2);
      expect(Math.abs(measuredOffset - offset)).toBeLessThan(0.35);
    }
  });

  it('rejects silence and pure noise', () => {
    const silence = new Float32Array(4096);
    expect(
      detectPitchYIN(silence, { sampleRate, minFreq: 55, maxFreq: 880 })
    ).toBeNull();

    // Pure white noise
    const noise = new Float32Array(4096);
    let seed = 42;
    for (let i = 0; i < noise.length; i++) {
      seed = (1664525 * seed + 1013904223) >>> 0;
      noise[i] = ((seed / 0xffffffff) * 2 - 1) * 0.2;
    }
    expect(
      detectPitchYIN(noise, { sampleRate, minFreq: 55, maxFreq: 880 })
    ).toBeNull();
  });

  it('correctly matches re-entrant High-G Ukulele strings (G4 vs C4)', () => {
    const ukeHighG = INSTRUMENTS.ukulele.tunings[0];
    const matchedG4 = matchClosestString(392.0, ukeHighG.strings, 440);
    const matchedC4 = matchClosestString(261.63, ukeHighG.strings, 440);
    expect(matchedG4?.string.stringNumber).toBe(4);
    expect(matchedG4?.string.label).toBe('G4');
    expect(matchedC4?.string.stringNumber).toBe(3);
    expect(matchedC4?.string.label).toBe('C4');
  });
});
