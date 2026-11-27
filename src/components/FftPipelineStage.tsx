import { useEffect, useMemo, useRef, useState } from 'react';
import { applyWindow, computeSpectrum, createWindow, WindowType } from '../dsp/fft';
import { computeAliasedFrequency, generateSampleStream, SignalParams } from '../dsp/signals';
import { prepareCanvas } from '../utils/canvas';

interface FftPipelineStageProps {
  params: SignalParams;
  timeSec: number;
  burstLevel: number;
  fftSize: number;
  windowType: WindowType;
  scaleMode: 'db' | 'linear';
  onChangeFftSize: (size: number) => void;
  onChangeWindowType: (type: WindowType) => void;
  onChangeScaleMode: (mode: 'db' | 'linear') => void;
}

export function FftPipelineStage({
  params,
  timeSec,
  burstLevel,
  fftSize,
  windowType,
  scaleMode,
  onChangeFftSize,
  onChangeWindowType,
  onChangeScaleMode,
}: FftPipelineStageProps) {
  const windowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const windowContainerRef = useRef<HTMLDivElement | null>(null);
  const spectrumContainerRef = useRef<HTMLDivElement | null>(null);

  const [winSize, setWinSize] = useState<{ w: number; h: number }>({ w: 520, h: 250 });
  const [specSize, setSpecSize] = useState<{ w: number; h: number }>({ w: 680, h: 250 });
  const [hoverBin, setHoverBin] = useState<number | null>(null);

  useEffect(() => {
    const el1 = windowContainerRef.current;
    const el2 = spectrumContainerRef.current;
    if (!el1 || !el2) return;

    const observer = new ResizeObserver(() => {
      const w1 = Math.floor(el1.getBoundingClientRect().width);
      const w2 = Math.floor(el2.getBoundingClientRect().width);
      if (w1 > 0) setWinSize({ w: w1, h: 250 });
      if (w2 > 0) setSpecSize({ w: w2, h: 250 });
    });
    observer.observe(el1);
    observer.observe(el2);
    return () => observer.disconnect();
  }, []);

  const sliceData = useMemo(() => {
    const stream = generateSampleStream(timeSec, fftSize, params, burstLevel);
    const raw = new Float64Array(fftSize);
    for (let i = 0; i < fftSize; i++) raw[i] = stream[i].combined;
    const win = createWindow(fftSize, windowType);
    const tapered = applyWindow(raw, win);
    const spectrum = computeSpectrum(raw, params.sampleRateHz, windowType, -80);
    return { raw, win, tapered, spectrum };
  }, [timeSec, burstLevel, fftSize, params, windowType]);

  const sliceDurationMs = (fftSize / params.sampleRateHz) * 1000;
  const bassAlias = computeAliasedFrequency(params.bassFreqHz, params.sampleRateHz);
  const trebleAlias = computeAliasedFrequency(params.trebleFreqHz, params.sampleRateHz);

  // Draw Step 1: Time Slice & Hann Window Taper
  useEffect(() => {
    const canvas = windowCanvasRef.current;
    if (!canvas) return;
    const ctx = prepareCanvas(canvas, winSize.w, winSize.h);
    if (!ctx) return;

    const { w, h } = winSize;
    const padLeft = 44;
    const padRight = 16;
    const padTop = 20;
    const padBottom = 32;
    const plotW = Math.max(10, w - padLeft - padRight);
    const plotH = Math.max(10, h - padTop - padBottom);
    const midY = padTop + plotH / 2;
    const yScale = (plotH / 2) * 0.82;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    // Zero baseline
    ctx.beginPath();
    ctx.moveTo(padLeft, midY);
    ctx.lineTo(w - padRight, midY);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Vertical slice markers
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.fillStyle = '#64748B';
    ctx.textBaseline = 'top';
    for (let i = 0; i <= 4; i++) {
      const frac = i / 4;
      const x = padLeft + frac * plotW;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.strokeStyle = '#F1F5F9';
      ctx.stroke();
      ctx.textAlign = i === 0 ? 'left' : i === 4 ? 'right' : 'center';
      ctx.fillText(`${Math.round(frac * fftSize)}`, x, padTop + plotH + 8);
    }

    const { raw, win, tapered } = sliceData;
    const maxSampleDraw = Math.min(fftSize, Math.max(256, Math.round(plotW * 1.5)));
    const stride = Math.max(1, Math.floor(fftSize / maxSampleDraw));

    // Raw unwindowed signal (faint slate when Hann is active)
    if (windowType === 'hann') {
      ctx.beginPath();
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
      ctx.lineWidth = 1.1;
      for (let i = 0; i < fftSize; i += stride) {
        const x = padLeft + (i / (fftSize - 1)) * plotW;
        const y = midY - Math.max(-1.2, Math.min(1.2, raw[i])) * yScale;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }

    // Tapered signal sent to FFT
    ctx.beginPath();
    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 1.6;
    for (let i = 0; i < fftSize; i += stride) {
      const x = padLeft + (i / (fftSize - 1)) * plotW;
      const y = midY - Math.max(-1.2, Math.min(1.2, tapered[i])) * yScale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Window envelope overlay (positive & negative mirror)
    ctx.save();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = windowType === 'hann' ? '#D97706' : '#DC2626';
    ctx.lineWidth = 1.8;

    ctx.beginPath();
    for (let i = 0; i < fftSize; i += stride) {
      const x = padLeft + (i / (fftSize - 1)) * plotW;
      const y = midY - win[i] * yScale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.beginPath();
    for (let i = 0; i < fftSize; i += stride) {
      const x = padLeft + (i / (fftSize - 1)) * plotW;
      const y = midY + win[i] * yScale;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }, [winSize, sliceData, fftSize, windowType]);

  // Draw Step 2 & 3: FFT Spectrum (Linear vs dB)
  useEffect(() => {
    const canvas = spectrumCanvasRef.current;
    if (!canvas) return;
    const ctx = prepareCanvas(canvas, specSize.w, specSize.h);
    if (!ctx) return;

    const { w, h } = specSize;
    const padLeft = 52;
    const padRight = 20;
    const padTop = 20;
    const padBottom = 32;
    const plotW = Math.max(10, w - padLeft - padRight);
    const plotH = Math.max(10, h - padTop - padBottom);
    const baseY = padTop + plotH;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    const { spectrum } = sliceData;
    const { binCount, linearMagnitudes, dbMagnitudes, frequenciesHz, sampleRateHz } = spectrum;
    const nyquist = sampleRateHz / 2;
    const floorDb = -80;

    // Y-axis grid
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    if (scaleMode === 'db') {
      const dbTicks = [0, -20, -40, -60, -80];
      for (const db of dbTicks) {
        const frac = (db - floorDb) / (0 - floorDb);
        const y = baseY - frac * plotH;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(w - padRight, y);
        ctx.strokeStyle = db === -80 ? '#CBD5E1' : '#F1F5F9';
        ctx.lineWidth = db === -80 ? 1.25 : 1;
        ctx.stroke();
        ctx.fillStyle = '#64748B';
        ctx.fillText(`${db} dB`, padLeft - 8, y);
      }
    } else {
      const linTicks = [1.0, 0.75, 0.5, 0.25, 0.0];
      for (const v of linTicks) {
        const y = baseY - v * plotH;
        ctx.beginPath();
        ctx.moveTo(padLeft, y);
        ctx.lineTo(w - padRight, y);
        ctx.strokeStyle = v === 0 ? '#CBD5E1' : '#F1F5F9';
        ctx.lineWidth = v === 0 ? 1.25 : 1;
        ctx.stroke();
        ctx.fillStyle = '#64748B';
        ctx.fillText(v.toFixed(2), padLeft - 8, y);
      }
    }

    // X-axis frequency ticks (Bass left -> Treble right)
    ctx.textBaseline = 'top';
    const xTickCount = 4;
    for (let i = 0; i <= xTickCount; i++) {
      const frac = i / xTickCount;
      const x = padLeft + frac * plotW;
      const hz = Math.round(frac * nyquist);
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, baseY);
      ctx.strokeStyle = '#F1F5F9';
      ctx.stroke();
      ctx.fillStyle = '#64748B';
      ctx.textAlign = i === 0 ? 'left' : i === xTickCount ? 'right' : 'center';
      ctx.fillText(hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : `${hz} Hz`, x, baseY + 8);
    }

    // Draw filled area + crisp spectrum curve across all bins
    const getNormHeight = (bin: number) => {
      if (scaleMode === 'db') {
        const db = dbMagnitudes[bin];
        return Math.max(0, Math.min(1, (db - floorDb) / (0 - floorDb)));
      }
      return Math.max(0, Math.min(1, linearMagnitudes[bin]));
    };

    // Subtle area fill
    ctx.beginPath();
    ctx.moveTo(padLeft, baseY);
    for (let k = 0; k < binCount; k++) {
      const x = padLeft + (k / (binCount - 1)) * plotW;
      const y = baseY - getNormHeight(k) * plotH;
      ctx.lineTo(x, y);
    }
    ctx.lineTo(padLeft + plotW, baseY);
    ctx.closePath();
    ctx.fillStyle = 'rgba(37, 99, 235, 0.12)';
    ctx.fill();

    // Spectrum line
    ctx.beginPath();
    for (let k = 0; k < binCount; k++) {
      const x = padLeft + (k / (binCount - 1)) * plotW;
      const y = baseY - getNormHeight(k) * plotH;
      if (k === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.strokeStyle = '#1D4ED8';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Annotate expected Bass & Treble peak positions
    const drawMarker = (hz: number, label: string, color: string) => {
      if (hz <= 0 || hz > nyquist) return;
      const x = padLeft + (hz / nyquist) * plotW;
      const bin = Math.min(binCount - 1, Math.max(0, Math.round(hz / spectrum.binWidthHz)));
      const y = baseY - getNormHeight(bin) * plotH;

      ctx.beginPath();
      ctx.arc(x, y, 4, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.font = '600 11px "IBM Plex Mono", monospace';
      ctx.fillStyle = color;
      ctx.textAlign = x > w * 0.72 ? 'right' : 'left';
      ctx.textBaseline = 'bottom';
      const labelX = x > w * 0.72 ? x - 8 : x + 8;
      ctx.fillText(label, labelX, Math.max(padTop + 14, y - 4));
    };

    drawMarker(bassAlias.apparentHz, `Bass ${Math.round(bassAlias.apparentHz)} Hz`, '#2563EB');
    drawMarker(
      trebleAlias.apparentHz,
      trebleAlias.isAliased
        ? `Aliased ${Math.round(trebleAlias.apparentHz)} Hz`
        : `Treble ${Math.round(trebleAlias.apparentHz)} Hz`,
      trebleAlias.isAliased ? '#D97706' : '#0D9488'
    );

    // Interactive hover crosshair
    if (hoverBin !== null && hoverBin >= 0 && hoverBin < binCount) {
      const x = padLeft + (hoverBin / (binCount - 1)) * plotW;
      const y = baseY - getNormHeight(hoverBin) * plotH;

      ctx.save();
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, baseY);
      ctx.strokeStyle = '#64748B';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.restore();

      ctx.beginPath();
      ctx.arc(x, y, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#0F172A';
      ctx.fill();

      const hz = frequenciesHz[hoverBin];
      const valText =
        scaleMode === 'db'
          ? `${dbMagnitudes[hoverBin].toFixed(1)} dB`
          : `${linearMagnitudes[hoverBin].toFixed(3)} lin`;
      ctx.font = '600 11px "IBM Plex Mono", monospace';
      ctx.fillStyle = '#0F172A';
      ctx.textAlign = x > w * 0.65 ? 'right' : 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(
        `Bin ${hoverBin} · ${Math.round(hz)} Hz · ${valText}`,
        x > w * 0.65 ? x - 8 : x + 8,
        padTop + 2
      );
    }
  }, [specSize, sliceData, scaleMode, hoverBin, bassAlias, trebleAlias]);

  const handleSpectrumHover = (clientX: number) => {
    const canvas = spectrumCanvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const padLeft = 52;
    const padRight = 20;
    const plotW = Math.max(10, rect.width - padLeft - padRight);
    const frac = Math.max(0, Math.min(1, (clientX - rect.left - padLeft) / plotW));
    const bin = Math.round(frac * (sliceData.spectrum.binCount - 1));
    setHoverBin(bin);
  };

  // Compute exact ratio of Bass peak vs Treble peak in Linear vs dB for the callout card
  const bassBin = Math.min(
    sliceData.spectrum.binCount - 1,
    Math.max(1, Math.round(bassAlias.apparentHz / sliceData.spectrum.binWidthHz))
  );
  const trebleBin = Math.min(
    sliceData.spectrum.binCount - 1,
    Math.max(1, Math.round(trebleAlias.apparentHz / sliceData.spectrum.binWidthHz))
  );
  const bassLin = sliceData.spectrum.linearMagnitudes[bassBin];
  const trebleLin = sliceData.spectrum.linearMagnitudes[trebleBin];
  const bassDb = sliceData.spectrum.dbMagnitudes[bassBin];
  const trebleDb = sliceData.spectrum.dbMagnitudes[trebleBin];

  return (
    <section id="fft-pipeline" className="scroll-mt-20 space-y-5">
      <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wider uppercase text-blue-700">
            03. How the Audio Graph Works (Steps 1–3)
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Windowing a Short Slice, FFT Unmixing &amp; Decibel Scaling
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-slate-600">
          <span>Slice: {fftSize} samples ({sliceDurationMs.toFixed(1)} ms)</span>
          <span aria-hidden="true">·</span>
          <span>Output: {sliceData.spectrum.binCount} FFT bins ({sliceData.spectrum.binWidthHz.toFixed(1)} Hz/bin)</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Step 1: Windowing */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Step 1. Grab a Short Slice &amp; Taper Edges
                </h3>
                <p className="text-xs text-slate-500">
                  Window function prevents sharp cutoff spikes
                </p>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Window function">
                <button
                  type="button"
                  onClick={() => onChangeWindowType('hann')}
                  aria-pressed={windowType === 'hann'}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    windowType === 'hann' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Hann Taper
                </button>
                <button
                  type="button"
                  onClick={() => onChangeWindowType('rectangular')}
                  aria-pressed={windowType === 'rectangular'}
                  className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    windowType === 'rectangular' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Sharp Cutoff
                </button>
              </div>
            </div>

            <div ref={windowContainerRef} className="w-full overflow-hidden rounded-lg border border-slate-200 bg-white">
              <canvas
                ref={windowCanvasRef}
                data-testid="window-canvas"
                style={{ width: '100%', height: '250px' }}
                className="block"
              />
            </div>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
            <div className="flex items-center gap-2">
              <label htmlFor="fft-size-select" className="text-xs font-medium text-slate-700">
                Slice Length
              </label>
              <select
                id="fft-size-select"
                value={fftSize}
                onChange={(e) => onChangeFftSize(Number(e.target.value))}
                className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-800"
              >
                <option value={256}>256 samples ({((256 / params.sampleRateHz) * 1000).toFixed(1)} ms)</option>
                <option value={512}>512 samples ({((512 / params.sampleRateHz) * 1000).toFixed(1)} ms)</option>
                <option value={1024}>1024 samples ({((1024 / params.sampleRateHz) * 1000).toFixed(1)} ms)</option>
              </select>
            </div>
            <span className="text-xs text-slate-500">
              {windowType === 'hann' ? 'Bell curve zeroes both ends' : '▲ Hard edges leak false Hz'}
            </span>
          </div>
        </div>

        {/* Step 2 & 3: FFT + Decibels */}
        <div className="lg:col-span-7 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Step 2 &amp; 3. Split Frequencies (FFT) &amp; Scale to Decibels
                </h3>
                <p className="text-xs text-slate-500">
                  Low Hz (bass) on the left to high Hz (treble) on the right
                </p>
              </div>

              <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1" role="group" aria-label="Amplitude scale">
                <button
                  type="button"
                  onClick={() => onChangeScaleMode('db')}
                  aria-pressed={scaleMode === 'db'}
                  className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    scaleMode === 'db' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Decibels (dB Log)
                </button>
                <button
                  type="button"
                  onClick={() => onChangeScaleMode('linear')}
                  aria-pressed={scaleMode === 'linear'}
                  className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                    scaleMode === 'linear' ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Linear Magnitude
                </button>
              </div>
            </div>

            <div ref={spectrumContainerRef} className="w-full overflow-hidden rounded-lg border border-slate-200 bg-white">
              <canvas
                ref={spectrumCanvasRef}
                data-testid="spectrum-canvas"
                style={{ width: '100%', height: '250px' }}
                className="block cursor-crosshair"
                onMouseMove={(e) => handleSpectrumHover(e.clientX)}
                onMouseLeave={() => setHoverBin(null)}
              />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-3 text-xs">
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <div className="text-slate-500">Bass Peak Energy</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-blue-700">
                {scaleMode === 'db' ? `${bassDb.toFixed(1)} dB` : `${bassLin.toFixed(3)} linear`}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <div className="text-slate-500">Treble Peak Energy</div>
              <div className="mt-0.5 font-mono font-semibold tabular-nums text-teal-700">
                {scaleMode === 'db' ? `${trebleDb.toFixed(1)} dB` : `${trebleLin.toFixed(3)} linear`}
              </div>
            </div>
            <div className="rounded-lg bg-slate-50 px-3 py-2">
              <div className="text-slate-500">Why Log Scale Matters</div>
              <div className="mt-0.5 font-medium text-slate-700">
                {scaleMode === 'db'
                  ? 'Treble boosted for human hearing'
                  : 'Bass crushes quiet treble near zero'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
