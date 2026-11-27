import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Sparkles } from 'lucide-react';
import { computeSpectrum, WindowType } from '../dsp/fft';
import { generateSampleStream, SignalParams } from '../dsp/signals';
import { prepareCanvas } from '../utils/canvas';

interface SpectrogramStageProps {
  params: SignalParams;
  timeSec: number;
  burstLevel: number;
  fftSize: number;
  windowType: WindowType;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onTriggerBurst: () => void;
}

const HISTORY_COLUMNS = 180;
const EQ_BARS = 48;

function dbToColor(db: number, floorDb = -80): [number, number, number] {
  const norm = Math.max(0, Math.min(1, (db - floorDb) / (0 - floorDb)));
  // Calibrated scientific ramp: crisp slate-900 -> cobalt -> teal -> bright amber
  if (norm < 0.35) {
    const t = norm / 0.35;
    return [
      Math.round(15 + t * 18),
      Math.round(23 + t * 48),
      Math.round(42 + t * 120),
    ];
  }
  if (norm < 0.7) {
    const t = (norm - 0.35) / 0.35;
    return [
      Math.round(33 - t * 20),
      Math.round(71 + t * 95),
      Math.round(162 - t * 14),
    ];
  }
  const t = (norm - 0.7) / 0.3;
  return [
    Math.round(13 + t * 232),
    Math.round(166 - t * 8),
    Math.round(148 - t * 120),
  ];
}

export function SpectrogramStage({
  params,
  timeSec,
  burstLevel,
  fftSize,
  windowType,
  isPlaying,
  onTogglePlay,
  onTriggerBurst,
}: SpectrogramStageProps) {
  const eqCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const specCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const eqContainerRef = useRef<HTMLDivElement | null>(null);
  const specContainerRef = useRef<HTMLDivElement | null>(null);

  const [eqSize, setEqSize] = useState<{ w: number; h: number }>({ w: 480, h: 250 });
  const [specSize, setSpecSize] = useState<{ w: number; h: number }>({ w: 680, h: 250 });

  // Rolling history of spectral slices for the waterfall spectrogram
  const historyRef = useRef<Float32Array[]>([]);

  useEffect(() => {
    const el1 = eqContainerRef.current;
    const el2 = specContainerRef.current;
    if (!el1 || !el2) return;
    const observer = new ResizeObserver(() => {
      const w1 = Math.floor(el1.getBoundingClientRect().width);
      const w2 = Math.floor(el2.getBoundingClientRect().width);
      if (w1 > 0) setEqSize({ w: w1, h: 250 });
      if (w2 > 0) setSpecSize({ w: w2, h: 250 });
    });
    observer.observe(el1);
    observer.observe(el2);
    return () => observer.disconnect();
  }, []);

  // Pre-seed initial spectrogram columns on first mount so it isn't blank
  useEffect(() => {
    if (historyRef.current.length > 0) return;
    const seedColumns: Float32Array[] = [];
    for (let i = 0; i < 64; i++) {
      const t = i * 0.016;
      const stream = generateSampleStream(t, fftSize, params);
      const raw = new Float64Array(fftSize);
      for (let k = 0; k < fftSize; k++) raw[k] = stream[k].combined;
      const res = computeSpectrum(raw, params.sampleRateHz, windowType, -80);
      seedColumns.push(Float32Array.from(res.dbMagnitudes));
    }
    historyRef.current = seedColumns;
  }, [fftSize, params, windowType]);

  // Compute current slice & push column whenever timeSec, params, or burstLevel change
  useEffect(() => {
    const stream = generateSampleStream(timeSec, fftSize, params, burstLevel);
    const raw = new Float64Array(fftSize);
    for (let i = 0; i < fftSize; i++) {
      raw[i] = stream[i].combined;
    }

    const spectrum = computeSpectrum(raw, params.sampleRateHz, windowType, -80);
    const col = Float32Array.from(spectrum.dbMagnitudes);
    historyRef.current.push(col);
    if (historyRef.current.length > HISTORY_COLUMNS) {
      historyRef.current.shift();
    }

    // 1. Draw Live Equalizer Bars (Hz vs dB)
    const eqCanvas = eqCanvasRef.current;
    if (eqCanvas) {
      const ctx = prepareCanvas(eqCanvas, eqSize.w, eqSize.h);
      if (ctx) {
        const { w, h } = eqSize;
        const padLeft = 48;
        const padRight = 14;
        const padTop = 18;
        const padBottom = 34;
        const plotW = Math.max(10, w - padLeft - padRight);
        const plotH = Math.max(10, h - padTop - padBottom);
        const baseY = padTop + plotH;
        const floorDb = -80;

        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);

        ctx.font = '500 10px "IBM Plex Mono", monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        for (const db of [0, -20, -40, -60, -80]) {
          const y = baseY - ((db - floorDb) / 80) * plotH;
          ctx.beginPath();
          ctx.moveTo(padLeft, y);
          ctx.lineTo(w - padRight, y);
          ctx.strokeStyle = db === -80 ? '#CBD5E1' : '#F1F5F9';
          ctx.stroke();
          ctx.fillStyle = '#64748B';
          ctx.fillText(`${db}`, padLeft - 6, y);
        }

        const binCount = spectrum.binCount;
        const barSlotW = plotW / EQ_BARS;
        const barW = Math.max(2, barSlotW * 0.72);

        for (let b = 0; b < EQ_BARS; b++) {
          const startBin = Math.floor((b / EQ_BARS) * binCount);
          const endBin = Math.max(startBin + 1, Math.floor(((b + 1) / EQ_BARS) * binCount));
          let maxDb = floorDb;
          for (let k = startBin; k < endBin && k < binCount; k++) {
            if (spectrum.dbMagnitudes[k] > maxDb) maxDb = spectrum.dbMagnitudes[k];
          }
          const norm = Math.max(0.02, (maxDb - floorDb) / 80);
          const barH = norm * plotH;
          const x = padLeft + b * barSlotW + (barSlotW - barW) / 2;
          const y = baseY - barH;

          ctx.fillStyle = b < EQ_BARS * 0.18 ? '#2563EB' : '#0D9488';
          ctx.fillRect(x, y, barW, barH);
        }

        ctx.textBaseline = 'top';
        ctx.fillStyle = '#64748B';
        const nyquist = params.sampleRateHz / 2;
        ctx.textAlign = 'left';
        ctx.fillText('0 Hz', padLeft, baseY + 10);
        ctx.textAlign = 'center';
        ctx.fillText(`${(nyquist / 2000).toFixed(1)} kHz`, padLeft + plotW / 2, baseY + 10);
        ctx.textAlign = 'right';
        ctx.fillText(`${(nyquist / 1000).toFixed(1)} kHz`, padLeft + plotW, baseY + 10);
      }
    }

    // 2. Draw Scrolling Waterfall Spectrogram (Time x Frequency x dB)
    const specCanvas = specCanvasRef.current;
    if (specCanvas) {
      const ctx = prepareCanvas(specCanvas, specSize.w, specSize.h);
      if (ctx) {
        const { w, h } = specSize;
        const padLeft = 52;
        const padRight = 14;
        const padTop = 18;
        const padBottom = 34;
        const plotW = Math.max(10, w - padLeft - padRight);
        const plotH = Math.max(10, h - padTop - padBottom);

        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);

        // Dark calibrated backdrop inside spectrogram matrix
        ctx.fillStyle = '#0F172A';
        ctx.fillRect(padLeft, padTop, plotW, plotH);

        const cols = historyRef.current;
        const colW = plotW / HISTORY_COLUMNS;
        const startOffset = HISTORY_COLUMNS - cols.length;
        const numDisplayBands = 96;
        const bandH = plotH / numDisplayBands;

        for (let c = 0; c < cols.length; c++) {
          const slice = cols[c];
          const x = padLeft + (startOffset + c) * colW;
          const binCount = slice.length;

          for (let band = 0; band < numDisplayBands; band++) {
            const startBin = Math.floor((band / numDisplayBands) * binCount);
            const endBin = Math.max(startBin + 1, Math.floor(((band + 1) / numDisplayBands) * binCount));
            let peakDb = -80;
            for (let k = startBin; k < endBin && k < binCount; k++) {
              if (slice[k] > peakDb) peakDb = slice[k];
            }
            const [r, g, bl] = dbToColor(peakDb, -80);
            ctx.fillStyle = `rgb(${r},${g},${bl})`;
            // Low Hz at bottom, High Hz at top
            const y = padTop + plotH - (band + 1) * bandH;
            ctx.fillRect(x, y, Math.ceil(colW + 0.5), Math.ceil(bandH + 0.5));
          }
        }

        // Frequency Y-axis labels
        const nyquist = params.sampleRateHz / 2;
        ctx.font = '500 10px "IBM Plex Mono", monospace';
        ctx.fillStyle = '#64748B';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${(nyquist / 1000).toFixed(1)}k`, padLeft - 6, padTop + 8);
        ctx.fillText(`${(nyquist / 2000).toFixed(1)}k`, padLeft - 6, padTop + plotH / 2);
        ctx.fillText('0 Hz', padLeft - 6, padTop + plotH - 6);

        // Time X-axis labels
        ctx.textBaseline = 'top';
        ctx.textAlign = 'left';
        ctx.fillText('Older Slices', padLeft, padTop + plotH + 10);
        ctx.textAlign = 'right';
        ctx.fillText('Sliding Analysis Window → Now', padLeft + plotW, padTop + plotH + 10);
      }
    }
  }, [timeSec, burstLevel, params, fftSize, windowType, eqSize, specSize]);

  return (
    <section id="spectrogram" className="scroll-mt-20 space-y-5">
      <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wider uppercase text-blue-700">
            04. Animating Over Time (Step 4)
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            From Live Equalizer Bars to a Scrolling Spectrogram
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onTogglePlay}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              isPlaying
                ? 'bg-blue-700 text-white hover:bg-blue-800'
                : 'bg-slate-900 text-white hover:bg-slate-800'
            }`}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{isPlaying ? 'Pause Window' : 'Slide Window'}</span>
          </button>

          <button
            type="button"
            onClick={onTriggerBurst}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Sparkles className="h-3.5 w-3.5 text-amber-600" aria-hidden="true" />
            <span>Trigger Cymbal Transient</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Live Bouncing Bar Graph */}
        <div className="lg:col-span-5 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <div className="mb-3 flex items-baseline justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Single Window: Live Bouncing Bars (Hz vs dB)
              </h3>
              <span className="font-mono text-xs text-slate-500">1 slice</span>
            </div>
            <div ref={eqContainerRef} className="w-full overflow-hidden rounded-lg border border-slate-200 bg-white">
              <canvas
                ref={eqCanvasRef}
                data-testid="live-eq-canvas"
                style={{ width: '100%', height: '250px' }}
                className="block"
              />
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-600">
            Displaying one analysis window at a time gives you the familiar bouncing equalizer bars—bass energy on the left, treble shimmer on the right.
          </p>
        </div>

        {/* Waterfall Spectrogram */}
        <div className="lg:col-span-7 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">
                Stacked Slices Over Time: Spectrogram
              </h3>
              <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums text-slate-500">
                <span>-80 dB</span>
                <span
                  className="h-2.5 w-24 rounded-xs"
                  style={{
                    background:
                      'linear-gradient(90deg, rgb(15,23,42) 0%, rgb(33,71,162) 35%, rgb(13,166,148) 70%, rgb(245,158,11) 100%)',
                  }}
                  aria-hidden="true"
                />
                <span>0 dB</span>
              </div>
            </div>

            <div ref={specContainerRef} className="w-full overflow-hidden rounded-lg border border-slate-200 bg-white">
              <canvas
                ref={specCanvasRef}
                data-testid="spectrogram-canvas"
                style={{ width: '100%', height: '250px' }}
                className="block"
              />
            </div>
          </div>
          <p className="mt-3 text-xs leading-relaxed text-slate-600">
            Stacking those vertical frequency slices side by side as the window slides forward turns a fleeting bar graph into a continuous time-frequency spectrogram.
          </p>
        </div>
      </div>
    </section>
  );
}
