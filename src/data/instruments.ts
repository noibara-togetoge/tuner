export type InstrumentId = 'guitar' | 'bass' | 'ukulele' | 'chromatic';

export interface StringSpec {
  /** 1-based string number (e.g., 6 down to 1 on guitar, where 6 is lowest/thickest) */
  stringNumber: number;
  /** Note name without octave, e.g., "E", "A", "C#" */
  note: string;
  /** Scientific octave number, e.g., 2 for E2 */
  octave: number;
  /** Full scientific pitch label, e.g., "E2" */
  label: string;
  /** MIDI note number (A4 = 69) */
  midi: number;
  /** Peg placement on headstock: left or right side, and index from bottom (nut) to top (tip) */
  pegSide: 'left' | 'right';
  pegOrder: number;
  /** Visual relative gauge thickness (0.3 - 1.0) */
  gauge: number;
}

export interface TuningPreset {
  id: string;
  name: string;
  shortName: string;
  description: string;
  strings: StringSpec[];
  /** Number of strings for 3D headstock geometry (e.g., 6, 4, 5) */
  headstockStyle: 'guitar-3x3' | 'bass-4inline' | 'bass-4plus1' | 'ukulele-2x2';
}

export interface InstrumentConfig {
  id: InstrumentId;
  name: string;
  nameEn: string;
  minFreq: number;
  maxFreq: number;
  windowSize: 4096 | 8192;
  highPassHz: number;
  lowPassHz: number;
  tunings: TuningPreset[];
}

export const NOTE_NAMES_SHARP = [
  'C',
  'C#',
  'D',
  'D#',
  'E',
  'F',
  'F#',
  'G',
  'G#',
  'A',
  'A#',
  'B',
] as const;

export const NOTE_NAMES_FLAT = [
  'C',
  'Db',
  'D',
  'Eb',
  'E',
  'F',
  'Gb',
  'G',
  'Ab',
  'A',
  'Bb',
  'B',
] as const;

export function midiToFrequency(midi: number, a4Freq = 440): number {
  return a4Freq * Math.pow(2, (midi - 69) / 12);
}

export function frequencyToMidiFloat(freq: number, a4Freq = 440): number {
  return 69 + 12 * Math.log2(freq / a4Freq);
}

export function centsBetween(freq: number, targetFreq: number): number {
  if (freq <= 0 || targetFreq <= 0) return 0;
  return 1200 * Math.log2(freq / targetFreq);
}

export interface NoteInfo {
  midi: number;
  note: string;
  octave: number;
  label: string;
  targetFreq: number;
  cents: number;
}

export function frequencyToNoteInfo(
  freq: number,
  a4Freq = 440,
  preferFlat = false
): NoteInfo {
  const midiFloat = frequencyToMidiFloat(freq, a4Freq);
  const midi = Math.round(midiFloat);
  const cents = (midiFloat - midi) * 100;
  const noteIndex = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const note = preferFlat ? NOTE_NAMES_FLAT[noteIndex] : NOTE_NAMES_SHARP[noteIndex];
  return {
    midi,
    note,
    octave,
    label: `${note}${octave}`,
    targetFreq: midiToFrequency(midi, a4Freq),
    cents,
  };
}

function makeString(
  stringNumber: number,
  midi: number,
  pegSide: 'left' | 'right',
  pegOrder: number,
  gauge: number,
  preferFlat = false
): StringSpec {
  const noteIndex = ((midi % 12) + 12) % 12;
  const octave = Math.floor(midi / 12) - 1;
  const note = preferFlat ? NOTE_NAMES_FLAT[noteIndex] : NOTE_NAMES_SHARP[noteIndex];
  return {
    stringNumber,
    note,
    octave,
    label: `${note}${octave}`,
    midi,
    pegSide,
    pegOrder,
    gauge,
  };
}

function guitar3x3(midis: [number, number, number, number, number, number], preferFlat = false): StringSpec[] {
  // Ordered left-to-right on fretboard: String 6 (low E) -> String 1 (high E)
  // On 3+3 headstock:
  // Left side (bottom to top): String 6 (order 0), String 5 (order 1), String 4 (order 2)
  // Right side (top to bottom): String 3 (order 2), String 2 (order 1), String 1 (order 0)
  return [
    makeString(6, midis[0], 'left', 0, 0.92, preferFlat),
    makeString(5, midis[1], 'left', 1, 0.78, preferFlat),
    makeString(4, midis[2], 'left', 2, 0.65, preferFlat),
    makeString(3, midis[3], 'right', 2, 0.52, preferFlat),
    makeString(2, midis[4], 'right', 1, 0.40, preferFlat),
    makeString(1, midis[5], 'right', 0, 0.30, preferFlat),
  ];
}

function bass4Inline(midis: [number, number, number, number], preferFlat = false): StringSpec[] {
  // Left-to-right: String 4 (E1) -> String 1 (G2), all 4 pegs on left side bottom-to-top
  return [
    makeString(4, midis[0], 'left', 0, 1.0, preferFlat),
    makeString(3, midis[1], 'left', 1, 0.84, preferFlat),
    makeString(2, midis[2], 'left', 2, 0.68, preferFlat),
    makeString(1, midis[3], 'left', 3, 0.54, preferFlat),
  ];
}

function bass5(midis: [number, number, number, number, number], preferFlat = false): StringSpec[] {
  // 4+1 headstock: Strings 5,4,3,2 on left side; String 1 (G2) on right side
  return [
    makeString(5, midis[0], 'left', 0, 1.08, preferFlat),
    makeString(4, midis[1], 'left', 1, 0.94, preferFlat),
    makeString(3, midis[2], 'left', 2, 0.80, preferFlat),
    makeString(2, midis[3], 'left', 3, 0.66, preferFlat),
    makeString(1, midis[4], 'right', 0, 0.52, preferFlat),
  ];
}

function ukulele2x2(midis: [number, number, number, number], preferFlat = false): StringSpec[] {
  // Left-to-right: String 4 (G4/G3) -> String 3 (C4) -> String 2 (E4) -> String 1 (A4)
  // 2+2 headstock: Left bottom=4, Left top=3, Right top=2, Right bottom=1
  return [
    makeString(4, midis[0], 'left', 0, 0.44, preferFlat),
    makeString(3, midis[1], 'left', 1, 0.56, preferFlat),
    makeString(2, midis[2], 'right', 1, 0.48, preferFlat),
    makeString(1, midis[3], 'right', 0, 0.36, preferFlat),
  ];
}

export const INSTRUMENTS: Record<InstrumentId, InstrumentConfig> = {
  guitar: {
    id: 'guitar',
    name: 'ギター',
    nameEn: 'Guitar',
    minFreq: 55,
    maxFreq: 880,
    windowSize: 4096,
    highPassHz: 55,
    lowPassHz: 2200,
    tunings: [
      {
        id: 'guitar-standard',
        name: 'スタンダード (E A D G B E)',
        shortName: 'Standard',
        description: '標準6弦チューニング',
        headstockStyle: 'guitar-3x3',
        strings: guitar3x3([40, 45, 50, 55, 59, 64]),
      },
      {
        id: 'guitar-drop-d',
        name: 'ドロップD (D A D G B E)',
        shortName: 'Drop D',
        description: '6弦を1音下げたロック向けチューニング',
        headstockStyle: 'guitar-3x3',
        strings: guitar3x3([38, 45, 50, 55, 59, 64]),
      },
      {
        id: 'guitar-half-step',
        name: '半音下げ (Eb Ab Db Gb Bb Eb)',
        shortName: 'Half-Step Down',
        description: '全弦を半音下げたチューニング',
        headstockStyle: 'guitar-3x3',
        strings: guitar3x3([39, 44, 49, 54, 58, 63], true),
      },
      {
        id: 'guitar-d-standard',
        name: '全音下げ (D G C F A D)',
        shortName: 'D Standard',
        description: '全弦を1音下げたチューニング',
        headstockStyle: 'guitar-3x3',
        strings: guitar3x3([38, 43, 48, 53, 57, 62]),
      },
      {
        id: 'guitar-dadgad',
        name: 'DADGAD (D A D G A D)',
        shortName: 'DADGAD',
        description: 'アコースティック・ケルティック向け変則チューニング',
        headstockStyle: 'guitar-3x3',
        strings: guitar3x3([38, 45, 50, 55, 57, 62]),
      },
      {
        id: 'guitar-open-g',
        name: 'オープンG (D G D G B D)',
        shortName: 'Open G',
        description: 'スライドギター・ブルース定番',
        headstockStyle: 'guitar-3x3',
        strings: guitar3x3([38, 43, 50, 55, 59, 62]),
      },
    ],
  },
  bass: {
    id: 'bass',
    name: 'ベース',
    nameEn: 'Bass',
    minFreq: 25,
    maxFreq: 420,
    windowSize: 8192,
    highPassHz: 24,
    lowPassHz: 1100,
    tunings: [
      {
        id: 'bass-4-standard',
        name: '4弦スタンダード (E A D G)',
        shortName: '4-Str Standard',
        description: '標準4弦ベース (E1 = 41.2Hz)',
        headstockStyle: 'bass-4inline',
        strings: bass4Inline([28, 33, 38, 43]),
      },
      {
        id: 'bass-4-drop-d',
        name: '4弦ドロップD (D A D G)',
        shortName: '4-Str Drop D',
        description: '4弦をD1に下げたチューニング',
        headstockStyle: 'bass-4inline',
        strings: bass4Inline([26, 33, 38, 43]),
      },
      {
        id: 'bass-4-half-step',
        name: '4弦半音下げ (Eb Ab Db Gb)',
        shortName: '4-Str Eb',
        description: '全弦を半音下げたチューニング',
        headstockStyle: 'bass-4inline',
        strings: bass4Inline([27, 32, 37, 42], true),
      },
      {
        id: 'bass-5-standard',
        name: '5弦スタンダード (B E A D G)',
        shortName: '5-Str Standard',
        description: 'Low-B (B0 = 30.87Hz) 対応5弦ベース',
        headstockStyle: 'bass-4plus1',
        strings: bass5([23, 28, 33, 38, 43]),
      },
    ],
  },
  ukulele: {
    id: 'ukulele',
    name: 'ウクレレ',
    nameEn: 'Ukulele',
    minFreq: 130,
    maxFreq: 1100,
    windowSize: 4096,
    highPassHz: 120,
    lowPassHz: 3200,
    tunings: [
      {
        id: 'uke-high-g',
        name: 'スタンダード High-G (G4 C4 E4 A4)',
        shortName: 'High-G',
        description: 'ソプラノ・コンサート・テナー標準',
        headstockStyle: 'ukulele-2x2',
        strings: ukulele2x2([67, 60, 64, 69]),
      },
      {
        id: 'uke-low-g',
        name: 'Low-G (G3 C4 E4 A4)',
        shortName: 'Low-G',
        description: '4弦を1オクターブ低くしたソロ向け設定',
        headstockStyle: 'ukulele-2x2',
        strings: ukulele2x2([55, 60, 64, 69]),
      },
      {
        id: 'uke-baritone',
        name: 'バリトン (D3 G3 B3 E4)',
        shortName: 'Baritone',
        description: 'ギターの1〜4弦と同じバリトンウクレレ設定',
        headstockStyle: 'ukulele-2x2',
        strings: ukulele2x2([50, 55, 59, 64]),
      },
    ],
  },
  chromatic: {
    id: 'chromatic',
    name: 'クロマチック',
    nameEn: 'Chromatic',
    minFreq: 26,
    maxFreq: 1600,
    windowSize: 8192,
    highPassHz: 24,
    lowPassHz: 3000,
    tunings: [
      {
        id: 'chromatic-all',
        name: '全音階フリー (C0 〜 G6)',
        shortName: 'Free',
        description: 'あらゆる楽器・変則チューニングに対応',
        headstockStyle: 'guitar-3x3',
        strings: [],
      },
    ],
  },
};

/**
 * Find the closest target string to the detected frequency.
 * Returns both the matched string and exact cents offset from that string.
 */
export function matchClosestString(
  freq: number,
  strings: StringSpec[],
  a4Freq = 440
): { string: StringSpec; targetFreq: number; cents: number } | null {
  if (strings.length === 0 || freq <= 0) return null;
  let bestString = strings[0];
  let bestTargetFreq = midiToFrequency(bestString.midi, a4Freq);
  let bestAbsCents = Math.abs(centsBetween(freq, bestTargetFreq));
  let bestCents = centsBetween(freq, bestTargetFreq);

  for (let i = 1; i < strings.length; i++) {
    const candidate = strings[i];
    const targetFreq = midiToFrequency(candidate.midi, a4Freq);
    const cents = centsBetween(freq, targetFreq);
    const absCents = Math.abs(cents);
    if (absCents < bestAbsCents) {
      bestAbsCents = absCents;
      bestCents = cents;
      bestString = candidate;
      bestTargetFreq = targetFreq;
    }
  }

  return {
    string: bestString,
    targetFreq: bestTargetFreq,
    cents: bestCents,
  };
}
