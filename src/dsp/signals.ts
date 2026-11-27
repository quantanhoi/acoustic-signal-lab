export interface SignalParams {
  bassFreqHz: number;
  bassAmp: number;
  trebleFreqHz: number;
  trebleAmp: number;
  sampleRateHz: number;
  dynamicEnvelope?: boolean;
}

export interface SignalPreset {
  id: string;
  label: string;
  description: string;
  params: SignalParams;
}

export const SIGNAL_PRESETS: SignalPreset[] = [
  {
    id: 'bass-cymbal',
    label: 'Bass Guitar + Cymbal',
    description: 'Deep 110 Hz string pluck carrying a delicate 4,200 Hz metallic shimmer.',
    params: {
      bassFreqHz: 110,
      bassAmp: 0.78,
      trebleFreqHz: 4200,
      trebleAmp: 0.16,
      sampleRateHz: 16000,
      dynamicEnvelope: true,
    },
  },
  {
    id: 'speech-sibilant',
    label: 'Voice + Sibilance',
    description: 'Warm 180 Hz vocal fundamental paired with crisp 5,400 Hz consonant air.',
    params: {
      bassFreqHz: 180,
      bassAmp: 0.68,
      trebleFreqHz: 5400,
      trebleAmp: 0.14,
      sampleRateHz: 16000,
      dynamicEnvelope: true,
    },
  },
  {
    id: 'aliasing-demo',
    label: 'Aliasing Trap',
    description: '6,200 Hz treble sampled at 8,000 Hz folds below Nyquist into a false 1,800 Hz tone.',
    params: {
      bassFreqHz: 120,
      bassAmp: 0.65,
      trebleFreqHz: 6200,
      trebleAmp: 0.34,
      sampleRateHz: 8000,
      dynamicEnvelope: false,
    },
  },
  {
    id: 'music-hi-fi',
    label: 'Hi-Fi Music Mix',
    description: '82 Hz sub-bass and 11,500 Hz air captured cleanly at a 44.1 kHz studio rate.',
    params: {
      bassFreqHz: 82,
      bassAmp: 0.82,
      trebleFreqHz: 11500,
      trebleAmp: 0.12,
      sampleRateHz: 44100,
      dynamicEnvelope: true,
    },
  },
];

export const SAMPLE_RATE_OPTIONS = [
  { value: 4000, label: '4 kHz', context: 'Lo-Fi / Extreme Aliasing' },
  { value: 8000, label: '8 kHz', context: 'Telephone Speech' },
  { value: 16000, label: '16 kHz', context: 'Wideband Speech' },
  { value: 44100, label: '44.1 kHz', context: 'CD Music Standard' },
  { value: 48000, label: '48 kHz', context: 'Studio Video Audio' },
] as const;

export function computeNyquistFrequency(sampleRateHz: number): number {
  return sampleRateHz / 2;
}

export function isAliasing(freqHz: number, sampleRateHz: number): boolean {
  return freqHz > computeNyquistFrequency(sampleRateHz);
}

/**
 * Computes the apparent aliased frequency (in Hz) when a sinusoid at `freqHz`
 * is sampled at `sampleRateHz`. Also returns whether phase is inverted.
 */
export function computeAliasedFrequency(
  freqHz: number,
  sampleRateHz: number
): { apparentHz: number; phaseInverted: boolean; isAliased: boolean } {
  const nyquist = computeNyquistFrequency(sampleRateHz);
  if (freqHz <= nyquist) {
    return { apparentHz: freqHz, phaseInverted: false, isAliased: false };
  }
  const mod = ((freqHz % sampleRateHz) + sampleRateHz) % sampleRateHz;
  if (mod > nyquist) {
    return {
      apparentHz: sampleRateHz - mod,
      phaseInverted: true,
      isAliased: true,
    };
  }
  return {
    apparentHz: mod,
    phaseInverted: false,
    isAliased: true,
  };
}

/**
 * Evaluates smooth musical amplitude modulation for animated playback so
 * the spectrum and spectrogram evolve visually over time.
 */
export function evaluateEnvelopes(
  tSec: number,
  dynamicEnvelope: boolean
): { bassEnv: number; trebleEnv: number } {
  if (!dynamicEnvelope) {
    return { bassEnv: 1, trebleEnv: 1 };
  }
  // Bass plucks every 0.8s with exponential decay + subtle sustain
  const bassCycle = tSec % 0.8;
  const bassEnv = 0.45 + 0.55 * Math.exp(-bassCycle * 4.5);

  // Cymbal / treble pulses offset at 0.4s and 1.2s with fast shimmer
  const trebleCycle = (tSec + 0.4) % 0.8;
  const trebleEnv = 0.3 + 0.7 * Math.exp(-trebleCycle * 7.5);

  return { bassEnv, trebleEnv };
}

export const CYMBAL_PARTIALS_HZ = [2850, 3920, 5140, 6480, 7890] as const;

export interface InstantSample {
  tSec: number;
  bass: number;
  treble: number;
  transient: number;
  combined: number;
  pcm16: number;
}

export function toPcm16(normalizedValue: number): number {
  const clamped = Math.max(-1, Math.min(1, normalizedValue));
  if (clamped < 0) {
    return Math.round(clamped * 32768);
  }
  return Math.round(clamped * 32767);
}

export function evaluateInstantSample(
  tSec: number,
  params: SignalParams,
  burstLevel = 0
): InstantSample {
  const { bassEnv, trebleEnv } = evaluateEnvelopes(tSec, Boolean(params.dynamicEnvelope));
  const bass = params.bassAmp * bassEnv * Math.sin(2 * Math.PI * params.bassFreqHz * tSec);
  const treble = params.trebleAmp * trebleEnv * Math.sin(2 * Math.PI * params.trebleFreqHz * tSec);

  let transient = 0;
  if (burstLevel > 0.001) {
    const partialGain = (burstLevel * 0.36) / CYMBAL_PARTIALS_HZ.length;
    for (let k = 0; k < CYMBAL_PARTIALS_HZ.length; k++) {
      transient += partialGain * Math.sin(2 * Math.PI * CYMBAL_PARTIALS_HZ[k] * tSec);
    }
  }

  const combined = bass + treble + transient;
  return {
    tSec,
    bass,
    treble,
    transient,
    combined,
    pcm16: toPcm16(combined),
  };
}

/**
 * Generates an array of discrete sampled values starting at `startTimeSec`
 * spaced by `1 / params.sampleRateHz`.
 */
export function generateSampleStream(
  startTimeSec: number,
  sampleCount: number,
  params: SignalParams,
  burstLevel = 0
): InstantSample[] {
  const dt = 1 / params.sampleRateHz;
  const samples = new Array<InstantSample>(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    samples[i] = evaluateInstantSample(startTimeSec + i * dt, params, burstLevel);
  }
  return samples;
}
