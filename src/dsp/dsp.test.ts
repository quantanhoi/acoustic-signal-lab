import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAliasedFrequency,
  computeNyquistFrequency,
  evaluateInstantSample,
  generateSampleStream,
  isAliasing,
  toPcm16,
} from './signals';
import { applyWindow, computeSpectrum, createWindow, magnitudeToDb } from './fft';

test('wave superposition equals exact sum of bass and treble at any instant', () => {
  const sample = evaluateInstantSample(0.0025, {
    bassFreqHz: 110,
    bassAmp: 0.75,
    trebleFreqHz: 4200,
    trebleAmp: 0.18,
    sampleRateHz: 16000,
    dynamicEnvelope: false,
  });

  assert.ok(Math.abs(sample.combined - (sample.bass + sample.treble)) < 1e-12);
});

test('16-bit PCM quantization clamps and maps [-1, 1] to [-32768, 32767]', () => {
  assert.equal(toPcm16(0), 0);
  assert.equal(toPcm16(1), 32767);
  assert.equal(toPcm16(-1), -32768);
  assert.equal(toPcm16(1.5), 32767);
  assert.equal(toPcm16(-1.5), -32768);
});

test('Nyquist limit and aliasing frequency folding are exact', () => {
  assert.equal(computeNyquistFrequency(16000), 8000);
  assert.equal(isAliasing(4200, 16000), false);
  assert.equal(isAliasing(6200, 8000), true);

  const alias = computeAliasedFrequency(6200, 8000);
  assert.equal(alias.isAliased, true);
  assert.equal(alias.apparentHz, 1800);
  assert.equal(alias.phaseInverted, true);

  const aliasAboveFs = computeAliasedFrequency(9200, 8000);
  assert.equal(aliasAboveFs.isAliased, true);
  assert.equal(aliasAboveFs.apparentHz, 1200);
  assert.equal(aliasAboveFs.phaseInverted, false);
});

test('Hann window tapers smoothly to zero at slice edges', () => {
  const win = createWindow(512, 'hann');
  assert.ok(Math.abs(win[0]) < 1e-12);
  assert.ok(Math.abs(win[511]) < 1e-12);
  assert.ok(win[255] > 0.99);

  const flat = new Float64Array(512).fill(1);
  const tapered = applyWindow(flat, win);
  assert.ok(Math.abs(tapered[0]) < 1e-12);
  assert.ok(Math.abs(tapered[511]) < 1e-12);
});

test('FFT unmixes bass and treble from a 512-sample combined stream into 256 bins', () => {
  const sampleRateHz = 16000;
  const fftSize = 512;
  const bassFreqHz = 125; // exact bin 4 (16000/512 = 31.25 Hz/bin -> 4 * 31.25 = 125 Hz)
  const trebleFreqHz = 4000; // exact bin 128

  const stream = generateSampleStream(0, fftSize, {
    bassFreqHz,
    bassAmp: 0.8,
    trebleFreqHz,
    trebleAmp: 0.1,
    sampleRateHz,
    dynamicEnvelope: false,
  });
  const combined = stream.map((s) => s.combined);

  const spectrum = computeSpectrum(combined, sampleRateHz, 'hann');
  assert.equal(spectrum.binCount, 256);
  assert.equal(spectrum.binWidthHz, 31.25);

  const bassBin = Math.round(bassFreqHz / spectrum.binWidthHz);
  const trebleBin = Math.round(trebleFreqHz / spectrum.binWidthHz);

  assert.ok(spectrum.linearMagnitudes[bassBin] > 0.75);
  assert.ok(spectrum.linearMagnitudes[trebleBin] > 0.08);
  assert.ok(spectrum.linearMagnitudes[bassBin] > spectrum.linearMagnitudes[trebleBin] * 6);

  // Verify dB scale compresses dynamic range so treble stays clearly visible above -80 dB floor
  const bassDb = spectrum.dbMagnitudes[bassBin];
  const trebleDb = spectrum.dbMagnitudes[trebleBin];
  assert.ok(bassDb > -3);
  assert.ok(trebleDb > -22);
  assert.equal(magnitudeToDb(0, -80), -80);
});

test('Hann window suppresses spectral leakage tails on non-integer bin frequencies', () => {
  const sampleRateHz = 16000;
  const fftSize = 512;
  // 1015 Hz falls halfway between bins (bin 32 = 1000 Hz, bin 33 = 1031.25 Hz)
  const stream = generateSampleStream(0, fftSize, {
    bassFreqHz: 1015.625,
    bassAmp: 0.9,
    trebleFreqHz: 5000,
    trebleAmp: 0,
    sampleRateHz,
    dynamicEnvelope: false,
  }).map((s) => s.combined);

  const rect = computeSpectrum(stream, sampleRateHz, 'rectangular');
  const hann = computeSpectrum(stream, sampleRateHz, 'hann');

  // Far-away bin (e.g. bin 80 = 2500 Hz) should have dramatically less leakage under Hann
  assert.ok(hann.linearMagnitudes[80] < rect.linearMagnitudes[80] * 0.05);
});

test('cymbal transient partials combine cleanly when burstLevel > 0', () => {
  const baseParams = {
    bassFreqHz: 110,
    bassAmp: 0.7,
    trebleFreqHz: 4200,
    trebleAmp: 0.15,
    sampleRateHz: 16000,
    dynamicEnvelope: false,
  };
  const quiet = evaluateInstantSample(0.0012, baseParams, 0);
  const burst = evaluateInstantSample(0.0012, baseParams, 1);

  assert.equal(quiet.transient, 0);
  assert.notEqual(burst.transient, 0);
  assert.ok(Math.abs(burst.combined - (burst.bass + burst.treble + burst.transient)) < 1e-12);
});
