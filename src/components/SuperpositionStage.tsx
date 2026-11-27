import { useEffect, useMemo, useRef, useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';
import { evaluateInstantSample, SignalParams } from '../dsp/signals';
import { prepareCanvas } from '../utils/canvas';

interface SuperpositionStageProps {
  params: SignalParams;
  timeSec: number;
  burstLevel: number;
  isPlaying: boolean;
}

export function SuperpositionStage({ params, timeSec, burstLevel, isPlaying }: SuperpositionStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [windowMs, setWindowMs] = useState<number>(16);
  const [showBass, setShowBass] = useState<boolean>(true);
  const [showTreble, setShowTreble] = useState<boolean>(true);
  const [showCombined, setShowCombined] = useState<boolean>(true);
  const [showDots, setShowDots] = useState<boolean>(true);
  const [isolateSingleSample, setIsolateSingleSample] = useState<boolean>(false);
  const [probeFraction, setProbeFraction] = useState<number>(0.42);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 800, h: 340 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) {
          setCanvasSize({ w, h: 340 });
        }
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  // Phase-lock the oscilloscope window to the bass fundamental when playing
  // so plucks and treble ripples stay visually legible at 1.0x real time
  const displayStartSec = isPlaying && params.bassFreqHz > 0
    ? Math.floor(timeSec * params.bassFreqHz) / params.bassFreqHz
    : timeSec;

  // Snap probe to the nearest actual discrete ADC sample within the visible window
  const probedSample = useMemo(() => {
    const spanSec = windowMs / 1000;
    const dt = 1 / params.sampleRateHz;
    const rawTime = displayStartSec + probeFraction * spanSec;
    const sampleIndex = Math.round(rawTime / dt);
    const snappedTime = sampleIndex * dt;
    return {
      sampleIndex,
      ...evaluateInstantSample(snappedTime, params, burstLevel),
    };
  }, [params, displayStartSec, burstLevel, windowMs, probeFraction]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = prepareCanvas(canvas, canvasSize.w, canvasSize.h);
    if (!ctx) return;

    const { w, h } = canvasSize;
    const padLeft = 56;
    const padRight = 20;
    const padTop = 24;
    const padBottom = 36;
    const plotW = Math.max(10, w - padLeft - padRight);
    const plotH = Math.max(10, h - padTop - padBottom);
    const midY = padTop + plotH / 2;
    const yScale = (plotH / 2) * 0.84;

    ctx.clearRect(0, 0, w, h);

    // Subtle grid background
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    // Horizontal grid lines (+1.0, +0.5, 0, -0.5, -1.0)
    const yLevels = [1, 0.5, 0, -0.5, -1];
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';

    for (const lvl of yLevels) {
      const y = midY - lvl * yScale;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(w - padRight, y);
      ctx.strokeStyle = lvl === 0 ? '#CBD5E1' : '#F1F5F9';
      ctx.lineWidth = lvl === 0 ? 1.5 : 1;
      ctx.stroke();

      ctx.fillStyle = '#64748B';
      ctx.fillText(lvl === 0 ? '0.0' : lvl.toFixed(1), padLeft - 10, y);
    }

    // Vertical time ticks (ms)
    const spanSec = windowMs / 1000;
    const numXTicks = 4;
    ctx.textBaseline = 'top';
    for (let i = 0; i <= numXTicks; i++) {
      const frac = i / numXTicks;
      const x = padLeft + frac * plotW;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 1;
      ctx.stroke();

      const relMs = (frac * windowMs).toFixed(1);
      ctx.fillStyle = '#64748B';
      ctx.textAlign = i === 0 ? 'left' : i === numXTicks ? 'right' : 'center';
      ctx.fillText(`+${relMs} ms`, x, padTop + plotH + 10);
    }

    // Continuous waves (hidden when isolating a single sample!)
    if (!isolateSingleSample) {
      const steps = Math.max(400, Math.round(plotW * 1.5));

      const drawCurve = (
        extractor: (t: number) => number,
        color: string,
        lineWidth: number,
        dashed = false
      ) => {
        ctx.save();
        ctx.beginPath();
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        if (dashed) ctx.setLineDash([5, 4]);
        for (let i = 0; i <= steps; i++) {
          const frac = i / steps;
          const t = displayStartSec + frac * spanSec;
          const val = Math.max(-1.25, Math.min(1.25, extractor(t)));
          const x = padLeft + frac * plotW;
          const y = midY - val * yScale;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.restore();
      };

      if (showBass) {
        drawCurve((t) => evaluateInstantSample(t, params, burstLevel).bass, 'rgba(37, 99, 235, 0.72)', 1.75);
      }
      if (showTreble) {
        drawCurve((t) => {
          const s = evaluateInstantSample(t, params, burstLevel);
          return s.treble + s.transient;
        }, 'rgba(13, 148, 136, 0.78)', 1.35);
      }
      if (showCombined) {
        drawCurve((t) => evaluateInstantSample(t, params, burstLevel).combined, '#0F172A', 2.4);
      }

      // Discrete PCM sample dots
      if (showDots) {
        const dt = 1 / params.sampleRateHz;
        const firstIdx = Math.ceil(displayStartSec / dt);
        const lastIdx = Math.floor((displayStartSec + spanSec) / dt);
        const totalVisible = Math.max(1, lastIdx - firstIdx + 1);

        // Thin out dot radius gently when very dense (e.g. 48 kHz over 20 ms)
        const stride = totalVisible > 220 ? Math.ceil(totalVisible / 160) : 1;
        const dotRadius = totalVisible > 140 ? 2.2 : 3.2;

        ctx.fillStyle = '#1D4ED8';
        for (let idx = firstIdx; idx <= lastIdx; idx += stride) {
          const t = idx * dt;
          const frac = (t - displayStartSec) / spanSec;
          const x = padLeft + frac * plotW;
          const s = evaluateInstantSample(t, params, burstLevel);
          const y = midY - Math.max(-1.25, Math.min(1.25, s.combined)) * yScale;

          ctx.beginPath();
          ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Highlighted single probed sample
    const probeFracClamped = Math.max(0, Math.min(1, (probedSample.tSec - displayStartSec) / spanSec));
    const px = padLeft + probeFracClamped * plotW;
    const py = midY - Math.max(-1.25, Math.min(1.25, probedSample.combined)) * yScale;

    // Hairline stem
    ctx.beginPath();
    ctx.moveTo(px, midY);
    ctx.lineTo(px, py);
    ctx.strokeStyle = '#DC2626';
    ctx.lineWidth = 1.75;
    ctx.stroke();

    // Vertical probe guide
    ctx.save();
    ctx.beginPath();
    ctx.setLineDash([3, 3]);
    ctx.moveTo(px, padTop);
    ctx.lineTo(px, padTop + plotH);
    ctx.strokeStyle = 'rgba(220, 38, 38, 0.35)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Outer halo + center dot
    ctx.beginPath();
    ctx.arc(px, py, isolateSingleSample ? 7.5 : 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.16)';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(px, py, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = '#DC2626';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    if (isolateSingleSample) {
      ctx.font = '600 12px "IBM Plex Mono", monospace';
      ctx.textAlign = px > w * 0.65 ? 'right' : 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#0F172A';
      const labelX = px > w * 0.65 ? px - 12 : px + 12;
      ctx.fillText(
        `PCM[${probedSample.sampleIndex}] = ${probedSample.pcm16 >= 0 ? '+' : ''}${probedSample.pcm16}`,
        labelX,
        Math.max(padTop + 18, py - 8)
      );
    }
  }, [canvasSize, params, displayStartSec, burstLevel, windowMs, showBass, showTreble, showCombined, showDots, isolateSingleSample, probedSample]);

  const handleCanvasPointer = (clientX: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const padLeft = 56;
    const padRight = 20;
    const plotW = Math.max(10, rect.width - padLeft - padRight);
    const relX = clientX - rect.left - padLeft;
    const frac = Math.max(0.02, Math.min(0.98, relX / plotW));
    setProbeFraction(frac);
  };

  return (
    <section id="superposition" className="scroll-mt-20 space-y-5">
      <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wider uppercase text-blue-700">
            01. Wave Superposition &amp; One Sample Stream
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            One Microphone Stream Holds Both Bass and Treble
          </h2>
        </div>
        <div className="flex items-center gap-3 text-xs text-slate-500">
          <span>Physical sum: <span className="font-mono text-slate-800">p(t) = p_bass(t) + p_treble(t)</span></span>
          <span aria-hidden="true">·</span>
          <span>Click chart to inspect any sample</span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Main Oscilloscope Stage */}
        <div className="lg:col-span-8 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowBass((v) => !v)}
                aria-pressed={showBass}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showBass
                    ? 'border-blue-200 bg-blue-50 text-blue-800'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <span className="h-2 w-2 rounded-xs bg-blue-600" aria-hidden="true" />
                Bass ({params.bassFreqHz} Hz)
              </button>
              <button
                type="button"
                onClick={() => setShowTreble((v) => !v)}
                aria-pressed={showTreble}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showTreble
                    ? 'border-teal-200 bg-teal-50 text-teal-800'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <span className="h-2 w-2 rounded-xs bg-teal-600" aria-hidden="true" />
                Treble ({params.trebleFreqHz.toLocaleString()} Hz)
              </button>
              <button
                type="button"
                onClick={() => setShowCombined((v) => !v)}
                aria-pressed={showCombined}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showCombined
                    ? 'border-slate-300 bg-slate-100 text-slate-900'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                <span className="h-2 w-2 rounded-xs bg-slate-900" aria-hidden="true" />
                Combined Stream
              </button>
              <button
                type="button"
                onClick={() => setShowDots((v) => !v)}
                aria-pressed={showDots}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  showDots
                    ? 'border-blue-200 bg-blue-50 text-blue-800'
                    : 'border-slate-200 bg-white text-slate-500'
                }`}
              >
                PCM Samples
              </button>
            </div>

            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="scope-zoom" className="text-xs font-medium text-slate-600 whitespace-nowrap">
                  Time Span
                </label>
                <select
                  id="scope-zoom"
                  value={windowMs}
                  onChange={(e) => setWindowMs(Number(e.target.value))}
                  className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 font-mono text-xs text-slate-800"
                >
                  <option value={4}>4 ms (Zoomed)</option>
                  <option value={10}>10 ms</option>
                  <option value={16}>16 ms</option>
                  <option value={25}>25 ms</option>
                </select>
              </div>

              <button
                type="button"
                onClick={() => setIsolateSingleSample((v) => !v)}
                aria-pressed={isolateSingleSample}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  isolateSingleSample
                    ? 'bg-rose-700 text-white hover:bg-rose-800'
                    : 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50'
                }`}
              >
                {isolateSingleSample ? (
                  <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                ) : (
                  <EyeOff className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{isolateSingleSample ? 'Show Full Wave' : 'Isolate 1 Dot'}</span>
              </button>
            </div>
          </div>

          <div ref={containerRef} className="relative w-full overflow-hidden rounded-lg border border-slate-200 bg-white">
            <canvas
              ref={canvasRef}
              data-testid="superposition-canvas"
              style={{ width: '100%', height: '340px' }}
              className="block cursor-crosshair"
              onClick={(e) => handleCanvasPointer(e.clientX)}
              onMouseMove={(e) => {
                if (e.buttons === 1) handleCanvasPointer(e.clientX);
              }}
            />
          </div>

          <p className="mt-3 text-xs leading-relaxed text-slate-600">
            Notice how the tiny, rapid treble zig-zags ride directly on top of the slow, sweeping bass wave. A microphone diaphragm outputs only one combined pressure stream—not two separate tracks.
          </p>
        </div>

        {/* Isolated Sample Inspector Panel */}
        <div className="lg:col-span-4 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div className="space-y-4">
            <div className="flex items-baseline justify-between border-b border-slate-100 pb-3">
              <h3 className="text-sm font-semibold text-slate-900">
                Single Sample Inspector
              </h3>
              <span className="font-mono text-xs tabular-nums text-slate-500">
                1 / {params.sampleRateHz.toLocaleString()} s
              </span>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="text-[11px] font-semibold tracking-wider uppercase text-slate-500">
                16-Bit PCM Output (Sample #{probedSample.sampleIndex})
              </div>
              <div className="mt-1 flex items-baseline gap-2">
                <span
                  data-testid="pcm-readout"
                  className="font-mono text-3xl font-bold tabular-nums text-slate-900"
                >
                  {probedSample.pcm16 >= 0 ? `+${probedSample.pcm16.toLocaleString()}` : probedSample.pcm16.toLocaleString()}
                </span>
                <span className="font-mono text-xs text-slate-500">/ ±32,767</span>
              </div>
              <div className="mt-2 font-mono text-xs tabular-nums text-slate-600">
                Time: {(probedSample.tSec * 1000).toFixed(3)} ms · Norm: {probedSample.combined >= 0 ? '+' : ''}
                {probedSample.combined.toFixed(4)}
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-600">Bass Contribution</span>
                <span className="font-mono font-semibold tabular-nums text-blue-700">
                  {probedSample.bass >= 0 ? '+' : ''}
                  {probedSample.bass.toFixed(4)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5 border-b border-slate-100">
                <span className="text-slate-600">Treble Contribution</span>
                <span className="font-mono font-semibold tabular-nums text-teal-700">
                  {probedSample.treble >= 0 ? '+' : ''}
                  {probedSample.treble.toFixed(4)}
                </span>
              </div>
              <div className="flex items-center justify-between py-1.5">
                <span className="font-semibold text-slate-900">Net Microphone Value</span>
                <span className="font-mono font-bold tabular-nums text-slate-900">
                  {probedSample.combined >= 0 ? '+' : ''}
                  {probedSample.combined.toFixed(4)}
                </span>
              </div>
            </div>
          </div>

          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs leading-relaxed text-slate-700">
            <p className="font-semibold text-slate-900">
              {isolateSingleSample
                ? 'One Isolated Dot Reveals Zero Frequency Info'
                : 'Why One Dot Cannot Show Hz'}
            </p>
            <p className="mt-1 text-slate-600">
              From the single number <span className="font-mono font-semibold text-slate-900">{probedSample.pcm16}</span> alone, infinitely many combinations of bass and treble waves pass through this exact coordinate. Frequency requires watching how fast values change across a short time slice.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
