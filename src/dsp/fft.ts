export type WindowType = 'hann' | 'rectangular';

export interface SpectrumResult {
  fftSize: number;
  binCount: number;
  sampleRateHz: number;
  binWidthHz: number;
  frequenciesHz: Float64Array;
  linearMagnitudes: Float64Array;
  dbMagnitudes: Float64Array;
  peakBin: number;
  peakFreqHz: number;
}

export function createWindow(size: number, type: WindowType): Float64Array {
  const win = new Float64Array(size);
  if (type === 'rectangular' || size <= 1) {
    win.fill(1);
    return win;
  }
  for (let n = 0; n < size; n++) {
    win[n] = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (size - 1)));
  }
  return win;
}

export function applyWindow(samples: Float64Array | number[], window: Float64Array): Float64Array {
  const n = Math.min(samples.length, window.length);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    out[i] = samples[i] * window[i];
  }
  return out;
}

/**
 * In-place Radix-2 Cooley-Tukey FFT.
 * `real` and `imag` must have length equal to a power of 2.
 */
export function fftInPlace(real: Float64Array, imag: Float64Array): void {
  const n = real.length;
  if (n === 0 || (n & (n - 1)) !== 0) {
    throw new Error(`FFT size must be a power of 2, received ${n}`);
  }

  // Bit-reversal permutation
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
  }

  // Butterfly stages
  for (let len = 2; len <= n; len <<= 1) {
    const halfLen = len >> 1;
    const angleStep = (-2 * Math.PI) / len;
    const wStepReal = Math.cos(angleStep);
    const wStepImag = Math.sin(angleStep);

    for (let i = 0; i < n; i += len) {
      let wReal = 1;
      let wImag = 0;
      for (let k = 0; k < halfLen; k++) {
        const evenIdx = i + k;
        const oddIdx = evenIdx + halfLen;

        const oddReal = real[oddIdx] * wReal - imag[oddIdx] * wImag;
        const oddImag = real[oddIdx] * wImag + imag[oddIdx] * wReal;

        real[oddIdx] = real[evenIdx] - oddReal;
        imag[oddIdx] = imag[evenIdx] - oddImag;
        real[evenIdx] += oddReal;
        imag[evenIdx] += oddImag;

        const nextWReal = wReal * wStepReal - wImag * wStepImag;
        wImag = wReal * wStepImag + wImag * wStepReal;
        wReal = nextWReal;
      }
    }
  }
}

export function magnitudeToDb(magnitude: number, floorDb = -80): number {
  const minMag = Math.pow(10, floorDb / 20);
  if (magnitude <= minMag) {
    return floorDb;
  }
  const db = 20 * Math.log10(magnitude);
  return Math.max(floorDb, Math.min(0, db));
}

export function computeSpectrum(
  samples: Float64Array | number[],
  sampleRateHz: number,
  windowType: WindowType,
  floorDb = -80
): SpectrumResult {
  const fftSize = samples.length;
  const win = createWindow(fftSize, windowType);
  const windowed = applyWindow(samples, win);

  // Coherent gain compensation so unit sine peaks near 1.0 (0 dB) regardless of window
  let winSum = 0;
  for (let i = 0; i < fftSize; i++) {
    winSum += win[i];
  }
  const coherentGain = winSum / fftSize || 1;

  const real = new Float64Array(fftSize);
  const imag = new Float64Array(fftSize);
  real.set(windowed);

  fftInPlace(real, imag);

  const binCount = fftSize >> 1;
  const binWidthHz = sampleRateHz / fftSize;
  const frequenciesHz = new Float64Array(binCount);
  const linearMagnitudes = new Float64Array(binCount);
  const dbMagnitudes = new Float64Array(binCount);

  let peakBin = 0;
  let peakMag = -1;

  for (let k = 0; k < binCount; k++) {
    frequenciesHz[k] = k * binWidthHz;
    const rawMag = Math.hypot(real[k], imag[k]);
    const scale = k === 0 ? 1 : 2;
    const normMag = (scale * rawMag) / (fftSize * coherentGain);
    linearMagnitudes[k] = normMag;
    dbMagnitudes[k] = magnitudeToDb(normMag, floorDb);

    if (k > 0 && normMag > peakMag) {
      peakMag = normMag;
      peakBin = k;
    }
  }

  return {
    fftSize,
    binCount,
    sampleRateHz,
    binWidthHz,
    frequenciesHz,
    linearMagnitudes,
    dbMagnitudes,
    peakBin,
    peakFreqHz: frequenciesHz[peakBin] ?? 0,
  };
}
