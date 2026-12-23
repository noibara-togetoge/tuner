import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  SlidersHorizontal,
  Volume2,
  VolumeX,
  Activity,
  RotateCcw,
  AlertCircle,
} from 'lucide-react';
import {
  INSTRUMENTS,
  InstrumentId,
  centsBetween,
  frequencyToNoteInfo,
  matchClosestString,
  midiToFrequency,
} from './data/instruments';
import { PitchEngine, PitchEngineStatus, TunerSample } from './audio/pitchEngine';
import { playReferenceTone } from './audio/referenceTone';
import { Instrument3DStage } from './components/Instrument3DStage';
import { PrecisionMeter } from './components/PrecisionMeter';
import { StringStrip } from './components/StringStrip';

const INSTRUMENT_ORDER: InstrumentId[] = ['guitar', 'bass', 'ukulele', 'chromatic'];

const INITIAL_SAMPLE: TunerSample = {
  frequency: null,
  rawFrequency: null,
  clarity: 0,
  rms: 0,
  inputLevel: 0,
  isActive: false,
  sampleRate: 48000,
  dspMs: 0,
};

export const App: React.FC = () => {
  const [instrumentId, setInstrumentId] = useState<InstrumentId>('guitar');
  const [tuningId, setTuningId] = useState<string>(INSTRUMENTS.guitar.tunings[0].id);
  const [a4Freq, setA4Freq] = useState<number>(440);
  const [lockedStringNumber, setLockedStringNumber] = useState<number | null>(null);
  const [playOnSelect, setPlayOnSelect] = useState<boolean>(true);
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [sensitivityLevel, setSensitivityLevel] = useState<number>(50); // 0..100

  const [engineStatus, setEngineStatus] = useState<PitchEngineStatus>('idle');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sample, setSample] = useState<TunerSample>(INITIAL_SAMPLE);

  const engineRef = useRef<PitchEngine | null>(null);

  const instrument = INSTRUMENTS[instrumentId];
  const tuning = useMemo(() => {
    return (
      instrument.tunings.find((t) => t.id === tuningId) ?? instrument.tunings[0]
    );
  }, [instrument, tuningId]);

  // Initialize PitchEngine once
  useEffect(() => {
    const engine = new PitchEngine(
      INSTRUMENTS.guitar,
      (nextSample) => {
        setSample(nextSample);
      },
      (status, err) => {
        setEngineStatus(status);
        setErrorMessage(err ?? null);
      }
    );
    engineRef.current = engine;
    return () => {
      engine.stop();
      engineRef.current = null;
    };
  }, []);

  // Reconfigure DSP window & bandpass filters whenever instrument changes
  useEffect(() => {
    engineRef.current?.setInstrument(instrument);
  }, [instrument]);

  // Update noise gate sensitivity (0 = strict gate for noisy rooms, 100 = ultra sensitive)
  useEffect(() => {
    // Map 0..100 -> 0.018..0.0018 (exponential)
    const normalized = sensitivityLevel / 100;
    const threshold = 0.018 * Math.pow(0.1, normalized);
    engineRef.current?.setSensitivity(threshold);
  }, [sensitivityLevel]);

  const handleSwitchInstrument = useCallback((nextId: InstrumentId) => {
    setInstrumentId(nextId);
    setTuningId(INSTRUMENTS[nextId].tunings[0].id);
    setLockedStringNumber(null);
  }, []);

  const handleSwitchTuning = useCallback((nextTuningId: string) => {
    setTuningId(nextTuningId);
    setLockedStringNumber(null);
  }, []);

  const handleToggleMic = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engineStatus === 'listening' || engineStatus === 'starting') {
      engine.stop();
      setSample(INITIAL_SAMPLE);
    } else {
      setErrorMessage(null);
      await engine.start();
    }
  }, [engineStatus]);

  const handlePlayReference = useCallback(
    (stringNumber: number) => {
      const spec = tuning.strings.find((s) => s.stringNumber === stringNumber);
      if (!spec) return;
      const freq = midiToFrequency(spec.midi, a4Freq);
      playReferenceTone(freq, instrumentId);
    },
    [tuning.strings, a4Freq, instrumentId]
  );

  const handleSelectString = useCallback(
    (stringNumber: number) => {
      // Toggle lock if clicking the already-locked string, or lock onto new string
      setLockedStringNumber((prev) => (prev === stringNumber ? null : stringNumber));
      if (playOnSelect) {
        const spec = tuning.strings.find((s) => s.stringNumber === stringNumber);
        if (spec) {
          playReferenceTone(midiToFrequency(spec.midi, a4Freq), instrumentId);
        }
      }
    },
    [playOnSelect, tuning.strings, a4Freq, instrumentId]
  );

  // Derive target note, string match, and exact cents offset
  const reading = useMemo(() => {
    const freq = sample.frequency;

    // Chromatic mode: match nearest semitone across full range
    if (instrumentId === 'chromatic' || tuning.strings.length === 0) {
      if (freq === null) {
        return {
          note: null,
          octave: null,
          stringNumber: null,
          targetFreq: null,
          cents: null,
        };
      }
      const info = frequencyToNoteInfo(freq, a4Freq, false);
      return {
        note: info.note,
        octave: info.octave,
        stringNumber: null,
        targetFreq: info.targetFreq,
        cents: info.cents,
      };
    }

    // Manual locked string mode
    if (lockedStringNumber !== null) {
      const spec = tuning.strings.find((s) => s.stringNumber === lockedStringNumber);
      if (spec) {
        const targetFreq = midiToFrequency(spec.midi, a4Freq);
        return {
          note: spec.note,
          octave: spec.octave,
          stringNumber: spec.stringNumber,
          targetFreq,
          cents: freq !== null ? centsBetween(freq, targetFreq) : null,
        };
      }
    }

    // Auto string match mode
    if (freq === null) {
      return {
        note: null,
        octave: null,
        stringNumber: null,
        targetFreq: null,
        cents: null,
      };
    }

    const matched = matchClosestString(freq, tuning.strings, a4Freq);
    if (!matched) {
      return {
        note: null,
        octave: null,
        stringNumber: null,
        targetFreq: null,
        cents: null,
      };
    }

    return {
      note: matched.string.note,
      octave: matched.string.octave,
      stringNumber: matched.string.stringNumber,
      targetFreq: matched.targetFreq,
      cents: matched.cents,
    };
  }, [sample.frequency, instrumentId, tuning.strings, lockedStringNumber, a4Freq]);

  const inTune =
    sample.isActive && reading.cents !== null && Math.abs(reading.cents) <= 2.5;
  const isListening = engineStatus === 'listening';

  return (
    <div className="app-shell">
      {/* Top Studio Header */}
      <header className="top-bar">
        <div className="brand">
          <div className="brand-dot" />
          <div className="brand-text">
            <span className="brand-title">ATELIER TUNER</span>
            <span className="brand-sub">YIN Sub-Cent 3D Studio Engine</span>
          </div>
        </div>

        {/* Instrument Tabs */}
        <nav className="instrument-tabs" aria-label="楽器の選択">
          {INSTRUMENT_ORDER.map((id) => {
            const cfg = INSTRUMENTS[id];
            return (
              <button
                key={id}
                type="button"
                className={`inst-tab ${instrumentId === id ? 'inst-tab--active' : ''}`}
                onClick={() => handleSwitchInstrument(id)}
              >
                {cfg.name}
              </button>
            );
          })}
        </nav>

        {/* Right Utility Actions */}
        <div className="top-actions">
          <button
            type="button"
            className={`icon-btn ${playOnSelect ? 'icon-btn--on' : ''}`}
            onClick={() => setPlayOnSelect((v) => !v)}
            title={
              playOnSelect
                ? '弦/ペグ選択時に基準音を鳴らす (ON)'
                : '弦/ペグ選択時の基準音をミュート中 (OFF)'
            }
            aria-label="基準音再生の切り替え"
          >
            {playOnSelect ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>

          <button
            type="button"
            className={`icon-btn ${showSettings ? 'icon-btn--on' : ''}`}
            onClick={() => setShowSettings((v) => !v)}
            title="キャリブレーション (A4 Hz) ・感度設定"
            aria-label="設定パネルを開く"
          >
            <SlidersHorizontal size={16} />
            <span className="a4-chip">A4={a4Freq}</span>
          </button>
        </div>
      </header>

      {/* Collapsible Precision Calibration Bar */}
      {showSettings && (
        <section className="settings-drawer" aria-label="キャリブレーションとマイク感度設定">
          <div className="setting-group">
            <div className="setting-head">
              <span>基準ピッチ (A4 キャリブレーション)</span>
              <div className="setting-presets">
                {[432, 440, 442, 444].map((hz) => (
                  <button
                    key={hz}
                    type="button"
                    className={`preset-pill ${a4Freq === hz ? 'preset-pill--active' : ''}`}
                    onClick={() => setA4Freq(hz)}
                  >
                    {hz}Hz
                  </button>
                ))}
              </div>
            </div>
            <div className="slider-row">
              <input
                type="range"
                min={430}
                max={450}
                step={0.5}
                value={a4Freq}
                onChange={(e) => setA4Freq(parseFloat(e.target.value))}
                aria-label="A4基準周波数"
              />
              <span className="slider-val">{a4Freq.toFixed(1)} Hz</span>
              {a4Freq !== 440 && (
                <button
                  type="button"
                  className="reset-btn"
                  onClick={() => setA4Freq(440)}
                  title="440Hzに戻す"
                >
                  <RotateCcw size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="setting-group">
            <div className="setting-head">
              <span>マイク入力感度 (ノイズゲート)</span>
              <span className="slider-val">
                {sensitivityLevel < 35
                  ? '周囲が騒がしい環境向け'
                  : sensitivityLevel > 70
                    ? '高感度（生音・静かな部屋）'
                    : '標準'}
              </span>
            </div>
            <div className="slider-row">
              <input
                type="range"
                min={0}
                max={100}
                step={5}
                value={sensitivityLevel}
                onChange={(e) => setSensitivityLevel(parseInt(e.target.value, 10))}
                aria-label="マイク入力感度"
              />
              <span className="slider-val">{sensitivityLevel}%</span>
            </div>
          </div>
        </section>
      )}

      {/* Error Alert */}
      {errorMessage && (
        <div className="error-banner" role="alert">
          <AlertCircle size={17} />
          <span>{errorMessage}</span>
        </div>
      )}

      {/* Main Responsive Studio Workspace */}
      <main className="studio-grid">
        {/* Left: Interactive 3D Headstock Stage */}
        <section className="panel panel-3d">
          <div className="panel-3d__top">
            <div className="tuning-selector-wrap">
              <span className="inst-badge">{instrument.nameEn.toUpperCase()}</span>
              {instrument.tunings.length > 1 ? (
                <select
                  className="tuning-select"
                  value={tuning.id}
                  onChange={(e) => handleSwitchTuning(e.target.value)}
                  aria-label="チューニングプリセットの選択"
                >
                  {instrument.tunings.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              ) : (
                <span className="tuning-static">{tuning.name}</span>
              )}
            </div>
          </div>

          <Instrument3DStage
            instrumentId={instrumentId}
            tuning={tuning}
            a4Freq={a4Freq}
            activeStringNumber={reading.stringNumber}
            lockedStringNumber={lockedStringNumber}
            cents={reading.cents}
            isActive={sample.isActive}
            inputLevel={sample.inputLevel}
            onSelectString={handleSelectString}
          />
        </section>

        {/* Right: Precision Studio Meter & Controls */}
        <section className="panel panel-console">
          <PrecisionMeter
            note={reading.note}
            octave={reading.octave}
            stringNumber={reading.stringNumber}
            detectedFreq={sample.frequency}
            targetFreq={reading.targetFreq}
            cents={reading.cents}
            isActive={sample.isActive}
            clarity={sample.clarity}
            isListening={isListening}
          />

          <StringStrip
            strings={tuning.strings}
            a4Freq={a4Freq}
            activeStringNumber={reading.stringNumber}
            lockedStringNumber={lockedStringNumber}
            inTune={inTune}
            isActive={sample.isActive}
            onSelectString={handleSelectString}
            onUnlockAuto={() => setLockedStringNumber(null)}
            onPlayReference={handlePlayReference}
          />

          {/* Microphone Control + Real-Time Input Signal Meter */}
          <div className="mic-dock">
            <button
              type="button"
              className={`mic-btn ${isListening ? 'mic-btn--active' : ''}`}
              onClick={handleToggleMic}
              disabled={engineStatus === 'starting'}
            >
              {isListening ? <MicOff size={19} /> : <Mic size={19} />}
              <span>
                {engineStatus === 'starting'
                  ? 'マイク初期化中...'
                  : isListening
                    ? 'チューニングを停止'
                    : 'マイクを開始してチューニング'}
              </span>
            </button>

            <div className="signal-strip" aria-label="マイク入力レベル">
              <div className="signal-bar-bg">
                <div
                  className={`signal-bar-fill ${inTune ? 'signal-bar-fill--in-tune' : ''}`}
                  style={{ width: `${Math.round(sample.inputLevel * 100)}%` }}
                />
              </div>
              <div className="dsp-telemetry">
                <Activity size={12} />
                <span>
                  {isListening
                    ? `${(sample.sampleRate / 1000).toFixed(1)}kHz • YIN ${instrument.windowSize}pt • ${sample.dspMs.toFixed(1)}ms`
                    : `RAW PCM • YIN ${instrument.windowSize}pt • ±0.1¢精度`}
                </span>
              </div>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};
export default App;
