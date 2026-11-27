import { useCallback, useEffect, useRef, useState } from 'react';
import { audioEngine } from './audio/audioEngine';
import { ControlDeck } from './components/ControlDeck';
import { FftPipelineStage } from './components/FftPipelineStage';
import { Header } from './components/Header';
import { SamplingAliasingStage } from './components/SamplingAliasingStage';
import { SpectrogramStage } from './components/SpectrogramStage';
import { SuperpositionStage } from './components/SuperpositionStage';
import { WindowType } from './dsp/fft';
import { SIGNAL_PRESETS, SignalParams } from './dsp/signals';

export default function App() {
  const initialPreset = SIGNAL_PRESETS[0];
  const [activePresetId, setActivePresetId] = useState<string>(initialPreset.id);
  const [params, setParams] = useState<SignalParams>(initialPreset.params);
  const [timeSec, setTimeSec] = useState<number>(0);
  const [burstLevel, setBurstLevel] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(() => {
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return false;
    }
    return true;
  });
  const [audioActive, setAudioActive] = useState<boolean>(false);

  const [fftSize, setFftSize] = useState<number>(512);
  const [windowType, setWindowType] = useState<WindowType>('hann');
  const [scaleMode, setScaleMode] = useState<'db' | 'linear'>('db');

  const lastTickRef = useRef<number | null>(null);
  const burstStartedAtRef = useRef<number | null>(null);

  // Real-time 1.0x clock progression when animation is active
  useEffect(() => {
    if (!isPlaying) {
      lastTickRef.current = null;
      return;
    }
    let rafId = 0;
    const step = (now: number) => {
      if (lastTickRef.current !== null) {
        const dt = Math.min(0.05, (now - lastTickRef.current) / 1000);
        setTimeSec((prev) => prev + dt);
      }
      lastTickRef.current = now;
      rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  // Smooth exponential decay for the cymbal transient burst (shared by graphs & audio)
  useEffect(() => {
    if (burstStartedAtRef.current === null) return;
    let rafId = 0;
    const decay = (now: number) => {
      if (burstStartedAtRef.current === null) return;
      const elapsed = Math.max(0, (now - burstStartedAtRef.current) / 1000);
      const level = Math.exp(-elapsed * 5.5);
      if (level < 0.01) {
        burstStartedAtRef.current = null;
        setBurstLevel(0);
        return;
      }
      setBurstLevel(level);
      rafId = requestAnimationFrame(decay);
    };
    rafId = requestAnimationFrame(decay);
    return () => cancelAnimationFrame(rafId);
  }, [burstLevel > 0]);

  // Keep Web Audio synthesis 100% locked to the same signal, clock, and burst state as the graphs
  useEffect(() => {
    if (audioActive) {
      audioEngine.sync(params, timeSec, burstLevel);
    }
  }, [audioActive, params, timeSec, burstLevel]);

  useEffect(() => {
    return () => {
      audioEngine.stop();
    };
  }, []);

  const handleToggleAudio = useCallback(() => {
    setAudioActive((prev) => {
      if (prev) {
        audioEngine.stop();
        return false;
      }
      audioEngine.start(params, timeSec, burstLevel);
      return true;
    });
  }, [params, timeSec, burstLevel]);

  const handleTriggerBurst = useCallback(() => {
    burstStartedAtRef.current = performance.now();
    setBurstLevel(1);
  }, []);

  const handleSelectPreset = useCallback((presetId: string) => {
    const found = SIGNAL_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setActivePresetId(found.id);
    setParams(found.params);
  }, []);

  const handleChangeParams = useCallback((patch: Partial<SignalParams>) => {
    setActivePresetId('custom');
    setParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleStepTime = useCallback(() => {
    setIsPlaying(false);
    setTimeSec((prev) => prev + 0.01);
  }, []);

  const handleResetTime = useCallback(() => {
    setTimeSec(0);
  }, []);

  return (
    <div id="top" className="min-h-screen bg-slate-50 text-slate-900">
      <Header audioActive={audioActive} onToggleAudio={handleToggleAudio} />

      <main className="mx-auto max-w-[1360px] space-y-10 px-6 py-6">
        {/* Hero Intro */}
        <section className="max-w-3xl space-y-2">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-slate-500">
            <span>Acoustic Signal Processing</span>
            <span aria-hidden="true">·</span>
            <span>Wave Superposition</span>
            <span aria-hidden="true">·</span>
            <span>PCM &amp; Nyquist Sampling</span>
            <span aria-hidden="true">·</span>
            <span>Windowed FFT &amp; Spectrograms</span>
          </div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-900 sm:text-4xl">
            How One Stream of Numbers Captures Bass, Treble &amp; Music Visualizers
          </h1>
          <p className="text-sm sm:text-base leading-relaxed text-slate-600">
            Explore how slow bass waves and rapid treble ripples add into one microphone stream—and how sliding time slices, Hann windowing, FFTs, and decibel scaling build live audio graphs.
          </p>
        </section>

        {/* Interactive Signal Generator Control Deck */}
        <ControlDeck
          params={params}
          activePresetId={activePresetId}
          isPlaying={isPlaying}
          timeSec={timeSec}
          onSelectPreset={handleSelectPreset}
          onChangeParams={handleChangeParams}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onStepTime={handleStepTime}
          onResetTime={handleResetTime}
        />

        {/* Part 1.1 & 1.2 + Isolated Sample Mystery */}
        <SuperpositionStage
          params={params}
          timeSec={timeSec}
          burstLevel={burstLevel}
          isPlaying={isPlaying}
        />

        {/* Part 1.3: Sample Rate & Aliasing */}
        <SamplingAliasingStage
          params={params}
          timeSec={timeSec}
          onSelectSampleRate={(sampleRateHz) => handleChangeParams({ sampleRateHz })}
        />

        {/* Part 2 (Steps 1–3): Windowing, FFT, and Linear vs dB */}
        <FftPipelineStage
          params={params}
          timeSec={timeSec}
          burstLevel={burstLevel}
          fftSize={fftSize}
          windowType={windowType}
          scaleMode={scaleMode}
          onChangeFftSize={setFftSize}
          onChangeWindowType={setWindowType}
          onChangeScaleMode={setScaleMode}
        />

        {/* Part 2 (Step 4): Sliding Window -> Live Bars & Waterfall Spectrogram */}
        <SpectrogramStage
          params={params}
          timeSec={timeSec}
          burstLevel={burstLevel}
          fftSize={fftSize}
          windowType={windowType}
          isPlaying={isPlaying}
          onTogglePlay={() => setIsPlaying((p) => !p)}
          onTriggerBurst={handleTriggerBurst}
        />
      </main>

      <footer className="mt-14 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-[1360px] flex-col gap-3 px-6 py-6 text-xs text-slate-500 sm:flex-row sm:items-center sm:justify-between">
          <div>
            Acoustic Signal Lab — Real-time Radix-2 FFT &amp; Web Audio synthesis running directly in your browser.
          </div>
          <div className="flex items-center gap-4">
            <a href="#top" className="font-medium text-slate-700 hover:text-slate-900">
              Back to top
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
