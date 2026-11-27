import { Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import {
  computeNyquistFrequency,
  isAliasing,
  SAMPLE_RATE_OPTIONS,
  SIGNAL_PRESETS,
  SignalParams,
} from '../dsp/signals';

interface ControlDeckProps {
  params: SignalParams;
  activePresetId: string;
  isPlaying: boolean;
  timeSec: number;
  onSelectPreset: (presetId: string) => void;
  onChangeParams: (patch: Partial<SignalParams>) => void;
  onTogglePlay: () => void;
  onStepTime: () => void;
  onResetTime: () => void;
}

export function ControlDeck({
  params,
  activePresetId,
  isPlaying,
  timeSec,
  onSelectPreset,
  onChangeParams,
  onTogglePlay,
  onStepTime,
  onResetTime,
}: ControlDeckProps) {
  const nyquist = computeNyquistFrequency(params.sampleRateHz);
  const trebleAliased = isAliasing(params.trebleFreqHz, params.sampleRateHz);

  return (
    <section
      aria-label="Signal generator controls"
      className="rounded-xl border border-slate-200 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between border-b border-slate-200 pb-5">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Signal presets">
          {SIGNAL_PRESETS.map((preset) => {
            const active = activePresetId === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectPreset(preset.id)}
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200 hover:text-slate-900'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onTogglePlay}
            className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
              isPlaying
                ? 'bg-blue-700 text-white hover:bg-blue-800'
                : 'bg-slate-100 text-slate-900 hover:bg-slate-200'
            }`}
          >
            {isPlaying ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
            <span>{isPlaying ? 'Pause Time' : 'Animate Time'}</span>
          </button>

          <button
            type="button"
            onClick={onStepTime}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <StepForward className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Step +10 ms</span>
          </button>

          <button
            type="button"
            onClick={onResetTime}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Reset</span>
          </button>

          <label className="ml-1 inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0">
            <input
              type="checkbox"
              checked={Boolean(params.dynamicEnvelope)}
              onChange={(e) => onChangeParams({ dynamicEnvelope: e.target.checked })}
              className="h-3.5 w-3.5 rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            <span>Musical Plucks</span>
          </label>

          <div className="ml-auto font-mono text-xs tabular-nums text-slate-500 pl-2">
            t = {(timeSec * 1000).toFixed(1)} ms
          </div>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-5">
        {/* Bass Frequency */}
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="bass-freq" className="text-xs font-semibold text-slate-700">
              Bass Frequency
            </label>
            <span className="font-mono text-sm font-semibold tabular-nums text-blue-700">
              {params.bassFreqHz} <span className="text-xs font-normal text-slate-500">Hz</span>
            </span>
          </div>
          <input
            id="bass-freq"
            type="range"
            min={50}
            max={400}
            step={5}
            value={params.bassFreqHz}
            onChange={(e) => onChangeParams({ bassFreqHz: Number(e.target.value) })}
          />
          <div className="flex justify-between font-mono text-[11px] tabular-nums text-slate-400">
            <span>50 Hz</span>
            <span>Low slow wave</span>
            <span>400 Hz</span>
          </div>
        </div>

        {/* Bass Amplitude */}
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="bass-amp" className="text-xs font-semibold text-slate-700">
              Bass Amplitude
            </label>
            <span className="font-mono text-sm font-semibold tabular-nums text-blue-700">
              {params.bassAmp.toFixed(2)} <span className="text-xs font-normal text-slate-500">rel</span>
            </span>
          </div>
          <input
            id="bass-amp"
            type="range"
            min={0}
            max={0.95}
            step={0.01}
            value={params.bassAmp}
            onChange={(e) => onChangeParams({ bassAmp: Number(e.target.value) })}
          />
          <div className="flex justify-between font-mono text-[11px] tabular-nums text-slate-400">
            <span>0.00</span>
            <span>High raw energy</span>
            <span>0.95</span>
          </div>
        </div>

        {/* Treble Frequency */}
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="treble-freq" className="text-xs font-semibold text-slate-700">
              Treble Frequency
            </label>
            <span
              className={`font-mono text-sm font-semibold tabular-nums ${
                trebleAliased ? 'text-amber-700' : 'text-teal-700'
              }`}
            >
              {params.trebleFreqHz.toLocaleString()} <span className="text-xs font-normal text-slate-500">Hz</span>
            </span>
          </div>
          <input
            id="treble-freq"
            type="range"
            min={600}
            max={12000}
            step={100}
            value={params.trebleFreqHz}
            onChange={(e) => onChangeParams({ trebleFreqHz: Number(e.target.value) })}
          />
          <div className="flex justify-between font-mono text-[11px] tabular-nums text-slate-400">
            <span>600 Hz</span>
            <span>{trebleAliased ? '▲ Above Nyquist' : 'Rapid zig-zag'}</span>
            <span>12 kHz</span>
          </div>
        </div>

        {/* Treble Amplitude */}
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="treble-amp" className="text-xs font-semibold text-slate-700">
              Treble Amplitude
            </label>
            <span className="font-mono text-sm font-semibold tabular-nums text-teal-700">
              {params.trebleAmp.toFixed(2)} <span className="text-xs font-normal text-slate-500">rel</span>
            </span>
          </div>
          <input
            id="treble-amp"
            type="range"
            min={0}
            max={0.55}
            step={0.01}
            value={params.trebleAmp}
            onChange={(e) => onChangeParams({ trebleAmp: Number(e.target.value) })}
          />
          <div className="flex justify-between font-mono text-[11px] tabular-nums text-slate-400">
            <span>0.00</span>
            <span>Subtle ripple</span>
            <span>0.55</span>
          </div>
        </div>

        {/* Sample Rate Selector */}
        <div className="flex flex-col gap-2">
          <div className="flex items-baseline justify-between gap-2">
            <label htmlFor="sample-rate-select" className="text-xs font-semibold text-slate-700">
              ADC Sample Rate
            </label>
            <span className="font-mono text-xs tabular-nums text-slate-500">
              Cap: {(nyquist / 1000).toFixed(nyquist % 1000 === 0 ? 0 : 2)} kHz
            </span>
          </div>
          <select
            id="sample-rate-select"
            value={params.sampleRateHz}
            onChange={(e) => onChangeParams({ sampleRateHz: Number(e.target.value) })}
            className="h-9 rounded-lg border border-slate-200 bg-slate-50 px-3 font-mono text-xs font-medium text-slate-900 focus:border-blue-600 focus:outline-none"
          >
            {SAMPLE_RATE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label} — {opt.context}
              </option>
            ))}
          </select>
          <div className="font-mono text-[11px] tabular-nums text-slate-500">
            {trebleAliased ? (
              <span className="font-semibold text-amber-700">▲ Aliasing active (&gt; {nyquist.toLocaleString()} Hz)</span>
            ) : (
              <span className="text-emerald-700">● Clean capture (&le; {nyquist.toLocaleString()} Hz)</span>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
