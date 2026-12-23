import React from 'react';
import { Volume2, Lock, Unlock } from 'lucide-react';
import { StringSpec, midiToFrequency } from '../data/instruments';

export interface StringStripProps {
  strings: StringSpec[];
  a4Freq: number;
  activeStringNumber: number | null;
  lockedStringNumber: number | null;
  inTune: boolean;
  isActive: boolean;
  onSelectString: (stringNumber: number) => void;
  onUnlockAuto: () => void;
  onPlayReference: (stringNumber: number) => void;
}

export const StringStrip: React.FC<StringStripProps> = ({
  strings,
  a4Freq,
  activeStringNumber,
  lockedStringNumber,
  inTune,
  isActive,
  onSelectString,
  onUnlockAuto,
  onPlayReference,
}) => {
  if (strings.length === 0) return null;

  return (
    <div className="string-strip-wrap">
      <div className="string-strip-header">
        <span className="section-label">弦ガイド / 基準音</span>
        <button
          type="button"
          className={`auto-badge ${lockedStringNumber === null ? 'auto-badge--active' : ''}`}
          onClick={onUnlockAuto}
          title="自動検出モードに切り替え"
        >
          {lockedStringNumber === null ? (
            <>
              <Unlock size={12} />
              <span>AUTO 自動判定</span>
            </>
          ) : (
            <>
              <Lock size={12} />
              <span>{lockedStringNumber}弦に固定中 (解除)</span>
            </>
          )}
        </button>
      </div>

      <div className="string-strip">
        {strings.map((s) => {
          const isTarget = s.stringNumber === activeStringNumber;
          const isLocked = s.stringNumber === lockedStringNumber;
          const targetHz = midiToFrequency(s.midi, a4Freq);

          return (
            <div
              key={s.stringNumber}
              className={`string-card ${isTarget && isActive ? 'string-card--active' : ''} ${
                isTarget && inTune ? 'string-card--in-tune' : ''
              } ${isLocked ? 'string-card--locked' : ''}`}
            >
              <button
                type="button"
                className="string-card__main"
                onClick={() => onSelectString(s.stringNumber)}
                title={`${s.stringNumber}弦 (${s.label}) を選択・基準音を鳴らす`}
              >
                <span className="string-card__num">{s.stringNumber}弦</span>
                <span className="string-card__note">
                  {s.note}
                  <sub>{s.octave}</sub>
                </span>
                <span className="string-card__hz">{targetHz.toFixed(1)}Hz</span>
              </button>
              <button
                type="button"
                className="string-card__play"
                onClick={(e) => {
                  e.stopPropagation();
                  onPlayReference(s.stringNumber);
                }}
                aria-label={`${s.stringNumber}弦 ${s.label} の基準音を再生`}
                title="基準音を鳴らす"
              >
                <Volume2 size={13} />
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
};
