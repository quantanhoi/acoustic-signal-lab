import { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeAliasedFrequency,
  computeNyquistFrequency,
  evaluateEnvelopes,
  SAMPLE_RATE_OPTIONS,
  SignalParams,
} from '../dsp/signals';
import { prepareCanvas } from '../utils/canvas';

interface SamplingAliasingStageProps {
  params: SignalParams;
  timeSec: number;
  onSelectSampleRate: (sampleRateHz: number) => void;
}

export function SamplingAliasingStage({
  params,
  timeSec,
  onSelectSampleRate,
}: SamplingAliasingStageProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 760, h: 250 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.floor(entry.contentRect.width);
        if (w > 0) setCanvasSize({ w, h: 250 });
      }
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const nyquistHz = computeNyquistFrequency(params.sampleRateHz);
  const aliasInfo = useMemo(
    () => computeAliasedFrequency(params.trebleFreqHz, params.sampleRateHz),
    [params.trebleFreqHz, params.sampleRateHz]
  );

  // Use a 2.5 ms zoomed-in window to make rapid treble cycles & ADC sample spacing clearly visible
  const zoomMs = 2.5;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = prepareCanvas(canvas, canvasSize.w, canvasSize.h);
    if (!ctx) return;

    const { w, h } = canvasSize;
    const padLeft = 52;
    const padRight = 20;
    const padTop = 22;
    const padBottom = 34;
    const plotW = Math.max(10, w - padLeft - padRight);
    const plotH = Math.max(10, h - padTop - padBottom);
    const midY = padTop + plotH / 2;
    const yScale = (plotH / 2) * 0.78;
    const spanSec = zoomMs / 1000;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, w, h);

    // Center axis
    ctx.beginPath();
    ctx.moveTo(padLeft, midY);
    ctx.lineTo(w - padRight, midY);
    ctx.strokeStyle = '#CBD5E1';
    ctx.lineWidth = 1.25;
    ctx.stroke();

    // Vertical ms grid
    ctx.font = '500 11px "IBM Plex Mono", monospace';
    ctx.textBaseline = 'top';
    for (let i = 0; i <= 5; i++) {
      const frac = i / 5;
      const x = padLeft + frac * plotW;
      ctx.beginPath();
      ctx.moveTo(x, padTop);
      ctx.lineTo(x, padTop + plotH);
      ctx.strokeStyle = '#F1F5F9';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#64748B';
      ctx.textAlign = i === 0 ? 'left' : i === 5 ? 'right' : 'center';
      ctx.fillText(`+${(frac * zoomMs).toFixed(1)} ms`, x, padTop + plotH + 10);
    }

    const amp = Math.max(0.15, params.trebleAmp);
    const normalizeY = (val: number) => midY - (val / amp) * yScale;

    // 1. True continuous treble wave
    const steps = 600;
    ctx.beginPath();
    ctx.strokeStyle = aliasInfo.isAliased ? 'rgba(13, 148, 136, 0.42)' : '#0D9488';
    ctx.lineWidth = aliasInfo.isAliased ? 1.5 : 2;
    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const t = timeSec + frac * spanSec;
      const { trebleEnv } = evaluateEnvelopes(t, Boolean(params.dynamicEnvelope));
      const val = amp * trebleEnv * Math.sin(2 * Math.PI * params.trebleFreqHz * t);
      const x = padLeft + frac * plotW;
      const y = normalizeY(val);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // 2. If aliased, draw the false lower-frequency wave reconstructed by the slow snapshots
    if (aliasInfo.isAliased) {
      ctx.save();
      ctx.beginPath();
      ctx.setLineDash([6, 4]);
      ctx.strokeStyle = '#D97706';
      ctx.lineWidth = 2.4;
      const sign = aliasInfo.phaseInverted ? -1 : 1;
      for (let i = 0; i <= steps; i++) {
        const frac = i / steps;
        const t = timeSec + frac * spanSec;
        const { trebleEnv } = evaluateEnvelopes(t, Boolean(params.dynamicEnvelope));
        const val = sign * amp * trebleEnv * Math.sin(2 * Math.PI * aliasInfo.apparentHz * t);
        const x = padLeft + frac * plotW;
        const y = normalizeY(val);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
    }

    // 3. Discrete ADC snapshots at 1 / sampleRateHz
    const dt = 1 / params.sampleRateHz;
    const firstIdx = Math.ceil(timeSec / dt);
    const lastIdx = Math.floor((timeSec + spanSec) / dt);
    const dotRadius = lastIdx - firstIdx > 70 ? 2.5 : 4;

    for (let idx = firstIdx; idx <= lastIdx; idx++) {
      const t = idx * dt;
      const frac = (t - timeSec) / spanSec;
      const x = padLeft + frac * plotW;
      const { trebleEnv } = evaluateEnvelopes(t, Boolean(params.dynamicEnvelope));
      const val = amp * trebleEnv * Math.sin(2 * Math.PI * params.trebleFreqHz * t);
      const y = normalizeY(val);

      // Vertical snapshot tick
      ctx.beginPath();
      ctx.moveTo(x, midY);
      ctx.lineTo(x, y);
      ctx.strokeStyle = aliasInfo.isAliased ? 'rgba(217, 119, 6, 0.35)' : 'rgba(13, 148, 136, 0.3)';
      ctx.lineWidth = 1;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
      ctx.fillStyle = aliasInfo.isAliased ? '#D97706' : '#0F172A';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Y-axis title
    ctx.save();
    ctx.fillStyle = '#64748B';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText('Treble', padLeft - 8, padTop + 12);
    ctx.restore();
  }, [canvasSize, params, timeSec, aliasInfo]);

  const samplesPerCycle = params.sampleRateHz / params.trebleFreqHz;

  return (
    <section id="sampling" className="scroll-mt-20 space-y-5">
      <div className="flex flex-col gap-2 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-wider uppercase text-blue-700">
            02. Sample Rate &amp; Nyquist Ceiling
          </p>
          <h2 className="mt-1 text-2xl font-bold tracking-tight text-slate-900">
            Why Sample Rate Determines the High-Frequency Ceiling
          </h2>
        </div>

        <div className="flex items-center gap-2 text-xs font-mono tabular-nums">
          <span
            data-testid="aliasing-status"
            className={`font-semibold ${aliasInfo.isAliased ? 'text-amber-700' : 'text-emerald-700'}`}
          >
            {aliasInfo.isAliased
              ? `▲ ALIASING: ${params.trebleFreqHz.toLocaleString()} Hz folds to ${Math.round(aliasInfo.apparentHz).toLocaleString()} Hz`
              : `● CLEAN CAPTURE: ${samplesPerCycle.toFixed(1)} samples / cycle`}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <div className="lg:col-span-8 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-0.5 w-4 bg-teal-600" aria-hidden="true" />
                True Acoustic Treble ({params.trebleFreqHz.toLocaleString()} Hz)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-slate-900" aria-hidden="true" />
                ADC Snapshots ({(params.sampleRateHz / 1000).toFixed(params.sampleRateHz % 1000 === 0 ? 0 : 1)} kHz)
              </span>
              {aliasInfo.isAliased && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-amber-700">
                  <span className="h-0.5 w-4 border-t-2 border-dashed border-amber-600" aria-hidden="true" />
                  False Aliased Wave ({Math.round(aliasInfo.apparentHz).toLocaleString()} Hz)
                </span>
              )}
            </div>

            <span className="font-mono text-xs tabular-nums text-slate-500">
              2.5 ms zoomed window
            </span>
          </div>

          <div ref={containerRef} className="w-full overflow-hidden rounded-lg border border-slate-200 bg-white">
            <canvas
              ref={canvasRef}
              data-testid="aliasing-canvas"
              style={{ width: '100%', height: '250px' }}
              className="block"
            />
          </div>

          <p className="mt-3 text-xs leading-relaxed text-slate-600">
            To capture a rapid treble oscillation without distortion, the Analog-to-Digital Converter must take more than 2 snapshots per cycle (the Nyquist limit, <span className="font-mono text-slate-800">fs / 2</span>). Try switching between <span className="font-mono font-medium">8 kHz</span> and <span className="font-mono font-medium">44.1 kHz</span> below.
          </p>
        </div>

        <div className="lg:col-span-4 flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Compare Real-World Sample Rates
            </h3>
            <p className="text-xs text-slate-600">
              Click any rate to test whether it captures your current <span className="font-mono font-semibold text-slate-900">{params.trebleFreqHz.toLocaleString()} Hz</span> treble wave cleanly:
            </p>

            <div className="space-y-2 pt-1">
              {SAMPLE_RATE_OPTIONS.map((opt) => {
                const cap = opt.value / 2;
                const active = params.sampleRateHz === opt.value;
                const fails = params.trebleFreqHz > cap;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => onSelectSampleRate(opt.value)}
                    className={`w-full flex items-center justify-between rounded-lg border px-3.5 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50/70'
                        : 'border-slate-200 bg-white hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-semibold text-slate-900">
                        {opt.label} <span className="font-normal text-slate-500">· {opt.context}</span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] tabular-nums text-slate-500">
                        Nyquist ceiling: {cap.toLocaleString()} Hz
                      </div>
                    </div>
                    <span
                      className={`font-mono text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                        fails ? 'text-amber-700' : 'text-emerald-700'
                      }`}
                    >
                      {fails ? '▲ Aliases' : '● Clean'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-4 border-t border-slate-100 pt-3 font-mono text-xs tabular-nums text-slate-600 flex justify-between">
            <span>Nyquist Limit: {nyquistHz.toLocaleString()} Hz</span>
            <span>dt: {(1000 / params.sampleRateHz).toFixed(3)} ms</span>
          </div>
        </div>
      </div>
    </section>
  );
}
