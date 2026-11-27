import { Volume2, VolumeX } from 'lucide-react';

interface HeaderProps {
  audioActive: boolean;
  onToggleAudio: () => void;
}

export function Header({ audioActive, onToggleAudio }: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-8 px-6 py-3.5">
        <a
          href="#top"
          className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
        >
          Acoustic Signal Lab
        </a>

        <nav aria-label="Primary sections" className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
          <a
            href="#superposition"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Superposition
          </a>
          <a
            href="#sampling"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Sampling
          </a>
          <a
            href="#fft-pipeline"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Window &amp; FFT
          </a>
          <a
            href="#spectrogram"
            className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
          >
            Spectrogram
          </a>
        </nav>

        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={onToggleAudio}
            aria-pressed={audioActive}
            className={`inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 ${
              audioActive
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'bg-blue-700 text-white hover:bg-blue-800'
            }`}
          >
            {audioActive ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
            <span>{audioActive ? 'Mute Audio' : 'Listen Live'}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
