import React, { useEffect, useRef } from 'react';

export interface PrecisionMeterProps {
  /** Detected note name, e.g. "E", "C#" */
  note: string | null;
  /** Octave number, e.g. 2 */
  octave: number | null;
  /** Active string number (null in chromatic mode) */
  stringNumber: number | null;
  /** Exact detected frequency in Hz */
  detectedFreq: number | null;
  /** Target frequency in Hz */
  targetFreq: number | null;
  /** Cents offset from target (-50..+50 or beyond) */
  cents: number | null;
  /** Whether audio pitch is actively sounding right now */
  isActive: boolean;
  /** Clarity 0..1 */
  clarity: number;
  /** Whether mic is currently listening */
  isListening: boolean;
}

export const PrecisionMeter: React.FC<PrecisionMeterProps> = ({
  note,
  octave,
  stringNumber,
  detectedFreq,
  targetFreq,
  cents,
  isActive,
  clarity,
  isListening,
}) => {
  const strobeCanvasRef = useRef<HTMLCanvasElement>(null);
  const needleGroupRef = useRef<SVGGElement>(null);

  // Store latest live values for 60fps needle + strobe animation
  const animRef = useRef({
    targetCents: 0,
    displayCents: 0,
    isActive: false,
    hasReading: false,
    phase: 0,
  });

  useEffect(() => {
    animRef.current.targetCents =
      cents !== null ? Math.max(-50, Math.min(50, cents)) : 0;
    animRef.current.isActive = isActive;
    animRef.current.hasReading = cents !== null;
  }, [cents, isActive]);

  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      rafId = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      const s = animRef.current;
      const target = s.hasReading ? s.targetCents : 0;
      // Critically-damped smooth needle glide
      const lerpFactor = 1 - Math.exp(-18 * dt);
      s.displayCents += (target - s.displayCents) * lerpFactor;

      // Update SVG needle rotation (-52deg .. +52deg)
      if (needleGroupRef.current) {
        const angle = (s.displayCents / 50) * 52;
        needleGroupRef.current.setAttribute(
          'transform',
          `rotate(${angle.toFixed(2)} 160 156)`
        );
      }

      // Render high-precision scrolling Strobe Strip
      const canvas = strobeCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const w = canvas.width;
          const h = canvas.height;
          ctx.clearRect(0, 0, w, h);

          // Advance strobe phase proportional to cent deviation:
          // Flat (<0) drifts LEFT, Sharp (>0) drifts RIGHT, 0 cents locks DEAD STILL!
          if (s.isActive) {
            const speed = Math.abs(s.targetCents) < 0.35 ? 0 : s.targetCents * 0.14;
            s.phase = (s.phase + speed * dt * 28) % 32;
            if (s.phase < 0) s.phase += 32;
          }

          const inTune = s.isActive && Math.abs(s.targetCents) <= 2.5;
          const isFlat = s.isActive && s.targetCents < -2.5;

          const segmentPeriod = 32;
          const barWidth = 15;

          for (let x = -segmentPeriod + s.phase; x < w + segmentPeriod; x += segmentPeriod) {
            const centerDist = Math.abs((x + barWidth * 0.5) - w * 0.5) / (w * 0.5);
            const edgeFade = Math.max(0.08, 1 - centerDist * centerDist * 0.92);

            if (!s.isActive) {
              ctx.fillStyle = `rgba(148, 163, 184, ${(0.12 * edgeFade).toFixed(3)})`;
            } else if (inTune) {
              ctx.fillStyle = `rgba(16, 185, 129, ${(0.9 * edgeFade).toFixed(3)})`;
            } else if (isFlat) {
              ctx.fillStyle = `rgba(245, 158, 11, ${(0.85 * edgeFade).toFixed(3)})`;
            } else {
              ctx.fillStyle = `rgba(56, 189, 248, ${(0.85 * edgeFade).toFixed(3)})`;
            }

            ctx.beginPath();
            ctx.roundRect(x, 3, barWidth, h - 6, 3);
            ctx.fill();
          }

          // Center reference reticle
          ctx.fillStyle = inTune ? '#34d399' : 'rgba(255,255,255,0.45)';
          ctx.fillRect(w * 0.5 - 1, 0, 2, h);
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const hasPitch = note !== null && cents !== null;
  const absCents = cents !== null ? Math.abs(cents) : 999;
  const inTune = hasPitch && isActive && absCents <= 2.5;
  const isFlat = hasPitch && isActive && cents! < -2.5;
  const isSharp = hasPitch && isActive && cents! > 2.5;

  let statusClass = 'meter-status--idle';
  let statusText = isListening ? '弦を弾いてください' : 'マイクを開始してチューニング';

  if (hasPitch && isActive) {
    if (inTune) {
      statusClass = 'meter-status--in-tune';
      statusText = 'PERFECT — チューニング完了';
    } else if (cents! < -15) {
      statusClass = 'meter-status--flat';
      statusText = '低い (♭) — ペグを巻く ↑';
    } else if (cents! < -2.5) {
      statusClass = 'meter-status--flat';
      statusText = 'やや低い (♭) — 少し巻く ↑';
    } else if (cents! > 15) {
      statusClass = 'meter-status--sharp';
      statusText = '高い (♯) — ペグを緩める ↓';
    } else {
      statusClass = 'meter-status--sharp';
      statusText = 'やや高い (♯) — 少し緩める ↓';
    }
  } else if (hasPitch && !isActive) {
    statusClass = 'meter-status--hold';
    statusText = '減衰ホールド中...';
  }

  const accentColor = inTune
    ? '#10b981'
    : isFlat
      ? '#f59e0b'
      : isSharp
        ? '#38bdf8'
        : '#64748b';

  // Generate calibration ticks from -50 to +50 every 2.5 cents
  const ticks: Array<{ angle: number; major: boolean; zero: boolean; centsVal: number }> = [];
  for (let c = -50; c <= 50; c += 2.5) {
    const angle = (c / 50) * 52;
    ticks.push({
      angle,
      major: c % 10 === 0,
      zero: c === 0,
      centsVal: c,
    });
  }

  return (
    <div className={`precision-meter ${inTune ? 'precision-meter--locked' : ''}`}>
      {/* Analog Arc Gauge */}
      <div className="gauge-wrap">
        <svg viewBox="0 0 320 170" className="gauge-svg" aria-hidden="true">
          <defs>
            <linearGradient id="inTuneZoneGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#10b981" stopOpacity="0.1" />
              <stop offset="50%" stopColor="#10b981" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#10b981" stopOpacity="0.1" />
            </linearGradient>
            <filter id="needleGlow" x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Subtle outer arc track */}
          <path
            d="M 55 74 A 132 132 0 0 1 265 74"
            fill="none"
            stroke="rgba(148, 163, 184, 0.14)"
            strokeWidth="3"
            strokeLinecap="round"
          />

          {/* In-tune green sweet spot arc (±3 cents) */}
          <path
            d="M 151 24.3 A 132 132 0 0 1 169 24.3"
            fill="none"
            stroke="url(#inTuneZoneGrad)"
            strokeWidth="5"
            strokeLinecap="round"
          />

          {/* Calibration ticks */}
          {ticks.map((tk) => {
            const rad = ((tk.angle - 90) * Math.PI) / 180;
            const rOuter = 132;
            const rInner = tk.zero ? 111 : tk.major ? 117 : 124;
            const x1 = 160 + rInner * Math.cos(rad);
            const y1 = 156 + rInner * Math.sin(rad);
            const x2 = 160 + rOuter * Math.cos(rad);
            const y2 = 156 + rOuter * Math.sin(rad);
            const isCenterZone = Math.abs(tk.centsVal) <= 2.5;
            return (
              <line
                key={tk.centsVal}
                x1={x1}
                y1={y1}
                x2={x2}
                y2={y2}
                stroke={
                  tk.zero
                    ? '#10b981'
                    : isCenterZone
                      ? 'rgba(16, 185, 129, 0.7)'
                      : tk.major
                        ? 'rgba(226, 232, 240, 0.65)'
                        : 'rgba(148, 163, 184, 0.28)'
                }
                strokeWidth={tk.zero ? 2.5 : tk.major ? 1.6 : 1}
                strokeLinecap="round"
              />
            );
          })}

          {/* Scale labels */}
          <text x="48" y="64" className="gauge-label" textAnchor="middle">
            -50¢
          </text>
          <text x="100" y="34" className="gauge-label" textAnchor="middle">
            -25
          </text>
          <text x="160" y="14" className="gauge-label gauge-label--zero" textAnchor="middle">
            0
          </text>
          <text x="220" y="34" className="gauge-label" textAnchor="middle">
            +25
          </text>
          <text x="272" y="64" className="gauge-label" textAnchor="middle">
            +50¢
          </text>

          {/* Flat / Sharp indicator symbols */}
          <text
            x="32"
            y="112"
            className={`gauge-symbol ${isFlat ? 'gauge-symbol--flat' : ''}`}
            textAnchor="middle"
          >
            ♭
          </text>
          <text
            x="288"
            y="112"
            className={`gauge-symbol ${isSharp ? 'gauge-symbol--sharp' : ''}`}
            textAnchor="middle"
          >
            ♯
          </text>

          {/* Precision Animated Needle */}
          <g ref={needleGroupRef} transform="rotate(0 160 156)">
            <line
              x1="160"
              y1="156"
              x2="160"
              y2="29"
              stroke={hasPitch ? accentColor : 'rgba(148, 163, 184, 0.32)'}
              strokeWidth={hasPitch ? 2.6 : 1.8}
              strokeLinecap="round"
              filter={hasPitch && isActive ? 'url(#needleGlow)' : undefined}
            />
            <circle
              cx="160"
              cy="156"
              r="7"
              fill="#0f141e"
              stroke={hasPitch ? accentColor : 'rgba(148, 163, 184, 0.35)'}
              strokeWidth="2.5"
            />
          </g>
        </svg>

        {/* Center Note Readout overlaid nicely in lower arc space */}
        <div className="note-readout">
          {stringNumber !== null && (
            <span className="note-string-tag">{stringNumber}弦</span>
          )}
          <div
            className={`note-big ${!hasPitch ? 'note-big--empty' : ''} ${
              inTune ? 'note-big--in-tune' : ''
            }`}
          >
            {note ?? '--'}
            {octave !== null && <sub className="note-octave">{octave}</sub>}
          </div>
        </div>
      </div>

      {/* Real-Time Strobe Phase Strip */}
      <div className="strobe-box" title="ストロボ表示：左に流れる＝低い、右に流れる＝高い、静止＝完璧">
        <span className="strobe-tag">STROBE</span>
        <canvas
          ref={strobeCanvasRef}
          width={320}
          height={18}
          className="strobe-canvas"
        />
      </div>

      {/* Numeric Precision Telemetry Row */}
      <div className="metrics-row">
        <div className="metric-cell">
          <span className="metric-label">偏差 (CENTS)</span>
          <span
            className="metric-value"
            style={{ color: hasPitch && isActive ? accentColor : undefined }}
          >
            {cents !== null
              ? `${cents > 0 ? '+' : ''}${cents.toFixed(1)} ¢`
              : '--.- ¢'}
          </span>
        </div>
        <div className="metric-divider" />
        <div className="metric-cell">
          <span className="metric-label">検出周波数</span>
          <span className="metric-value">
            {detectedFreq !== null ? `${detectedFreq.toFixed(2)} Hz` : '---.-- Hz'}
          </span>
        </div>
        <div className="metric-divider" />
        <div className="metric-cell">
          <span className="metric-label">基準目標</span>
          <span className="metric-value metric-value--muted">
            {targetFreq !== null ? `${targetFreq.toFixed(2)} Hz` : '---.-- Hz'}
          </span>
        </div>
      </div>

      {/* Clear Action Instruction Badge */}
      <div className={`meter-status ${statusClass}`}>
        <span className="meter-status__dot" />
        <span>{statusText}</span>
        {isActive && clarity > 0 && (
          <span className="meter-status__clarity">
            信頼度 {Math.round(clarity * 100)}%
          </span>
        )}
      </div>
    </div>
  );
};
