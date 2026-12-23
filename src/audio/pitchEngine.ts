import { detectPitchYIN } from './yin';
import {
  InstrumentConfig,
  centsBetween,
} from '../data/instruments';

export interface TunerSample {
  /** Smoothed detected frequency in Hz (null if silent/unpitched) */
  frequency: number | null;
  /** Raw unsmoothed frequency in Hz */
  rawFrequency: number | null;
  /** Pitch clarity 0..1 */
  clarity: number;
  /** Input RMS level 0..1 */
  rms: number;
  /** Normalized visual input meter level 0..1 */
  inputLevel: number;
  /** True when a clear note is actively detected; false during hold/standby */
  isActive: boolean;
  /** Sample rate of the active AudioContext */
  sampleRate: number;
  /** Latency / processing time in ms */
  dspMs: number;
}

export type PitchEngineStatus = 'idle' | 'starting' | 'listening' | 'error';

export class PitchEngine {
  private audioCtx: AudioContext | null = null;
  private mediaStream: MediaStream | null = null;
  private sourceNode: MediaStreamAudioSourceNode | null = null;
  private highPassNode: BiquadFilterNode | null = null;
  private lowPassNode: BiquadFilterNode | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private analyserNode: AnalyserNode | null = null;
  private silentGain: GainNode | null = null;
  private fallbackRaf: number | null = null;
  private fallbackBuf: Float32Array<ArrayBuffer> | null = null;

  private instrument: InstrumentConfig;
  private rmsThreshold = 0.0045;

  private medianWindow: number[] = [];
  private smoothedFreq: number | null = null;
  private lastValidTimestamp = 0;
  private lastClarity = 0;

  private onSample: (sample: TunerSample) => void;
  private onStatus: (status: PitchEngineStatus, errorMessage?: string) => void;

  constructor(
    instrument: InstrumentConfig,
    onSample: (sample: TunerSample) => void,
    onStatus: (status: PitchEngineStatus, errorMessage?: string) => void
  ) {
    this.instrument = instrument;
    this.onSample = onSample;
    this.onStatus = onStatus;
  }

  public setInstrument(instrument: InstrumentConfig): void {
    const prevWindow = this.instrument.windowSize;
    this.instrument = instrument;
    this.resetSmoothing();

    if (this.highPassNode && this.audioCtx) {
      this.highPassNode.frequency.setTargetAtTime(
        instrument.highPassHz,
        this.audioCtx.currentTime,
        0.02
      );
    }
    if (this.lowPassNode && this.audioCtx) {
      this.lowPassNode.frequency.setTargetAtTime(
        instrument.lowPassHz,
        this.audioCtx.currentTime,
        0.02
      );
    }

    if (this.workletNode && prevWindow !== instrument.windowSize) {
      this.workletNode.port.postMessage({
        type: 'configure',
        bufferSize: instrument.windowSize,
        hopSize: instrument.windowSize === 8192 ? 1024 : 768,
      });
    }
    if (this.analyserNode && prevWindow !== instrument.windowSize) {
      this.analyserNode.fftSize = instrument.windowSize;
      this.fallbackBuf = new Float32Array(new ArrayBuffer(instrument.windowSize * 4));
    }
  }

  public setSensitivity(rmsThreshold: number): void {
    this.rmsThreshold = Math.max(0.001, Math.min(0.05, rmsThreshold));
  }

  private resetSmoothing(): void {
    this.medianWindow = [];
    this.smoothedFreq = null;
    this.lastValidTimestamp = 0;
    this.lastClarity = 0;
  }

  public async start(): Promise<void> {
    if (this.audioCtx) return;

    this.onStatus('starting');

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error(
          'このブラウザはマイク入力に対応していないか、HTTPS接続が必要です。'
        );
      }

      // Explicitly disable voice-call DSP so the ADC gives raw instrumental PCM
      this.mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
        video: false,
      });

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;

      this.audioCtx = new AudioCtx({
        latencyHint: 'interactive',
      });

      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume();
      }

      this.sourceNode = this.audioCtx.createMediaStreamSource(this.mediaStream);

      // Continuous streaming Butterworth bandpass in native Web Audio C++ DSP (zero frame transient)
      this.highPassNode = this.audioCtx.createBiquadFilter();
      this.highPassNode.type = 'highpass';
      this.highPassNode.frequency.value = this.instrument.highPassHz;
      this.highPassNode.Q.value = Math.SQRT1_2;

      this.lowPassNode = this.audioCtx.createBiquadFilter();
      this.lowPassNode.type = 'lowpass';
      this.lowPassNode.frequency.value = this.instrument.lowPassHz;
      this.lowPassNode.Q.value = Math.SQRT1_2;

      this.sourceNode.connect(this.highPassNode);
      this.highPassNode.connect(this.lowPassNode);

      this.silentGain = this.audioCtx.createGain();
      this.silentGain.gain.value = 0;

      let workletReady = false;
      if (this.audioCtx.audioWorklet) {
        try {
          const workletUrl = new URL('./pitch-worklet.js', document.baseURI).href;
          await this.audioCtx.audioWorklet.addModule(workletUrl);
          this.workletNode = new AudioWorkletNode(
            this.audioCtx,
            'pitch-capture-processor',
            {
              numberOfInputs: 1,
              numberOfOutputs: 1,
              channelCount: 1,
              processorOptions: {
                bufferSize: this.instrument.windowSize,
                hopSize: this.instrument.windowSize === 8192 ? 1024 : 768,
              },
            }
          );

          this.workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
            if (event.data instanceof Float32Array) {
              this.processFrame(event.data);
            }
          };

          this.lowPassNode.connect(this.workletNode);
          this.workletNode.connect(this.silentGain);
          this.silentGain.connect(this.audioCtx.destination);
          workletReady = true;
        } catch {
          // Gracefully fall back to AnalyserNode if AudioWorklet is unavailable
          workletReady = false;
        }
      }

      if (!workletReady) {
        this.analyserNode = this.audioCtx.createAnalyser();
        this.analyserNode.fftSize = this.instrument.windowSize;
        this.analyserNode.smoothingTimeConstant = 0;
        this.lowPassNode.connect(this.analyserNode);
        this.fallbackBuf = new Float32Array(
          new ArrayBuffer(this.instrument.windowSize * 4)
        );
        this.runFallbackLoop();
      }

      this.resetSmoothing();
      this.onStatus('listening');
    } catch (err) {
      this.stop();
      const message =
        err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'マイクへのアクセスが拒否されました。ブラウザの設定でマイクを許可してください。'
          : err instanceof DOMException && err.name === 'NotFoundError'
            ? 'マイクデバイスが見つかりませんでした。マイクを接続してください。'
            : err instanceof Error
              ? err.message
              : 'マイクの起動に失敗しました。';
      this.onStatus('error', message);
    }
  }

  private runFallbackLoop(): void {
    const tick = () => {
      if (!this.analyserNode || !this.fallbackBuf || !this.audioCtx) return;
      this.analyserNode.getFloatTimeDomainData(this.fallbackBuf);
      this.processFrame(this.fallbackBuf);
      this.fallbackRaf = requestAnimationFrame(tick);
    };
    this.fallbackRaf = requestAnimationFrame(tick);
  }

  private processFrame(frame: Float32Array): void {
    if (!this.audioCtx) return;
    const t0 = performance.now();
    const sampleRate = this.audioCtx.sampleRate;

    // Compute raw RMS for real-time input meter
    let sumSq = 0;
    for (let i = 0; i < frame.length; i++) {
      sumSq += frame[i] * frame[i];
    }
    const rms = Math.sqrt(sumSq / frame.length);
    // Log-compressed visual level (dB scale -54dB to -6dB)
    const db = 20 * Math.log10(Math.max(rms, 1e-6));
    const inputLevel = Math.max(0, Math.min(1, (db + 54) / 48));

    const result = detectPitchYIN(frame, {
      sampleRate,
      minFreq: this.instrument.minFreq,
      maxFreq: this.instrument.maxFreq,
      threshold: 0.14,
      fallbackThreshold: 0.27,
      rmsThreshold: this.rmsThreshold,
    });

    const dspMs = performance.now() - t0;
    const now = performance.now();

    if (result) {
      // 3-point median filter to kill single-frame transient glitches
      this.medianWindow.push(result.frequency);
      if (this.medianWindow.length > 3) {
        this.medianWindow.shift();
      }
      const sorted = [...this.medianWindow].sort((a, b) => a - b);
      const medianFreq = sorted[Math.floor(sorted.length / 2)];

      if (this.smoothedFreq === null) {
        this.smoothedFreq = medianFreq;
      } else {
        const diffCents = Math.abs(centsBetween(medianFreq, this.smoothedFreq));
        if (diffCents > 28) {
          // Plucked a different string or fast peg turn -> snap quickly
          this.smoothedFreq = medianFreq;
          this.medianWindow = [medianFreq];
        } else {
          // Smooth settling near target pitch for studio-grade stability
          const alpha = diffCents > 6 ? 0.32 : 0.17;
          this.smoothedFreq = this.smoothedFreq * (1 - alpha) + medianFreq * alpha;
        }
      }

      this.lastValidTimestamp = now;
      this.lastClarity = result.clarity;

      this.onSample({
        frequency: this.smoothedFreq,
        rawFrequency: result.frequency,
        clarity: result.clarity,
        rms,
        inputLevel,
        isActive: true,
        sampleRate,
        dspMs,
      });
    } else {
      // Hold last reading briefly (650ms) as note decays, then return to standby
      const elapsed = now - this.lastValidTimestamp;
      if (this.smoothedFreq !== null && elapsed < 650) {
        this.onSample({
          frequency: this.smoothedFreq,
          rawFrequency: null,
          clarity: this.lastClarity * Math.max(0, 1 - elapsed / 650),
          rms,
          inputLevel,
          isActive: false,
          sampleRate,
          dspMs,
        });
      } else {
        this.smoothedFreq = null;
        this.medianWindow = [];
        this.onSample({
          frequency: null,
          rawFrequency: null,
          clarity: 0,
          rms,
          inputLevel,
          isActive: false,
          sampleRate,
          dspMs,
        });
      }
    }
  }

  public stop(): void {
    if (this.fallbackRaf !== null) {
      cancelAnimationFrame(this.fallbackRaf);
      this.fallbackRaf = null;
    }
    if (this.workletNode) {
      this.workletNode.port.onmessage = null;
      this.workletNode.disconnect();
      this.workletNode = null;
    }
    if (this.analyserNode) {
      this.analyserNode.disconnect();
      this.analyserNode = null;
    }
    if (this.lowPassNode) {
      this.lowPassNode.disconnect();
      this.lowPassNode = null;
    }
    if (this.highPassNode) {
      this.highPassNode.disconnect();
      this.highPassNode = null;
    }
    if (this.sourceNode) {
      this.sourceNode.disconnect();
      this.sourceNode = null;
    }
    if (this.silentGain) {
      this.silentGain.disconnect();
      this.silentGain = null;
    }
    if (this.mediaStream) {
      for (const track of this.mediaStream.getTracks()) {
        track.stop();
      }
      this.mediaStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
    this.fallbackBuf = null;
    this.resetSmoothing();
    this.onStatus('idle');
  }
}
