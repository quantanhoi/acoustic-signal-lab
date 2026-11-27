import {
  computeAliasedFrequency,
  CYMBAL_PARTIALS_HZ,
  evaluateEnvelopes,
  SignalParams,
} from '../dsp/signals';

class AcousticAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private bassOsc: OscillatorNode | null = null;
  private trebleOsc: OscillatorNode | null = null;
  private bassGain: GainNode | null = null;
  private trebleGain: GainNode | null = null;
  private cymbalOscs: OscillatorNode[] = [];
  private cymbalGains: GainNode[] = [];
  private isPlaying = false;

  public start(params: SignalParams, timeSec: number, burstLevel = 0): void {
    if (this.isPlaying) {
      this.sync(params, timeSec, burstLevel);
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    const now = this.ctx.currentTime;

    // Equal master scaling so Bass, Treble, and Cymbal transients keep their exact DSP amplitude ratios
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.setValueAtTime(0.0001, now);
    this.masterGain.gain.exponentialRampToValueAtTime(0.22, now + 0.05);
    this.masterGain.connect(this.ctx.destination);

    this.bassGain = this.ctx.createGain();
    this.trebleGain = this.ctx.createGain();
    this.bassGain.connect(this.masterGain);
    this.trebleGain.connect(this.masterGain);

    this.bassOsc = this.ctx.createOscillator();
    this.bassOsc.type = 'sine';
    this.trebleOsc = this.ctx.createOscillator();
    this.trebleOsc.type = 'sine';

    this.bassOsc.connect(this.bassGain);
    this.trebleOsc.connect(this.trebleGain);

    this.bassOsc.start(now);
    this.trebleOsc.start(now);

    this.cymbalOscs = [];
    this.cymbalGains = [];
    for (let i = 0; i < CYMBAL_PARTIALS_HZ.length; i++) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      gain.gain.setValueAtTime(0, now);
      osc.connect(gain);
      gain.connect(this.masterGain);
      osc.start(now);
      this.cymbalOscs.push(osc);
      this.cymbalGains.push(gain);
    }

    this.isPlaying = true;
    this.sync(params, timeSec, burstLevel);
  }

  /**
   * Synchronizes Web Audio oscillators and gains directly to the exact same
   * parameters, simulation clock (`timeSec`), aliasing rules, and transient
   * burst state used by the visual graphs.
   */
  public sync(params: SignalParams, timeSec: number, burstLevel = 0): void {
    if (
      !this.isPlaying ||
      !this.ctx ||
      !this.bassOsc ||
      !this.trebleOsc ||
      !this.bassGain ||
      !this.trebleGain
    ) {
      return;
    }

    const now = this.ctx.currentTime;
    const { bassEnv, trebleEnv } = evaluateEnvelopes(timeSec, Boolean(params.dynamicEnvelope));

    const bassFreq = computeAliasedFrequency(params.bassFreqHz, params.sampleRateHz).apparentHz;
    const trebleFreq = computeAliasedFrequency(params.trebleFreqHz, params.sampleRateHz).apparentHz;

    // Mute frequencies that fold below audible threshold (< 15 Hz / DC) instead of clamping up
    const bassTargetGain = bassFreq >= 15 ? params.bassAmp * bassEnv : 0;
    const trebleTargetGain = trebleFreq >= 15 ? params.trebleAmp * trebleEnv : 0;

    if (bassFreq >= 15) {
      this.bassOsc.frequency.setTargetAtTime(bassFreq, now, 0.012);
    }
    if (trebleFreq >= 15) {
      this.trebleOsc.frequency.setTargetAtTime(trebleFreq, now, 0.012);
    }

    this.bassGain.gain.setTargetAtTime(bassTargetGain, now, 0.012);
    this.trebleGain.gain.setTargetAtTime(trebleTargetGain, now, 0.012);

    const partialTargetGain =
      burstLevel > 0.001 ? (burstLevel * 0.36) / CYMBAL_PARTIALS_HZ.length : 0;

    for (let i = 0; i < CYMBAL_PARTIALS_HZ.length; i++) {
      const osc = this.cymbalOscs[i];
      const gain = this.cymbalGains[i];
      if (!osc || !gain) continue;
      const aliasedHz = computeAliasedFrequency(
        CYMBAL_PARTIALS_HZ[i],
        params.sampleRateHz
      ).apparentHz;

      if (aliasedHz >= 15) {
        osc.frequency.setTargetAtTime(aliasedHz, now, 0.012);
        gain.gain.setTargetAtTime(partialTargetGain, now, 0.01);
      } else {
        gain.gain.setTargetAtTime(0, now, 0.01);
      }
    }
  }

  public stop(): void {
    if (!this.isPlaying) return;
    this.isPlaying = false;

    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.setTargetAtTime(0.0001, now, 0.02);
      const bOsc = this.bassOsc;
      const tOsc = this.trebleOsc;
      const cOscs = [...this.cymbalOscs];
      const mGain = this.masterGain;
      setTimeout(() => {
        try {
          bOsc?.stop();
          bOsc?.disconnect();
          tOsc?.stop();
          tOsc?.disconnect();
          for (const osc of cOscs) {
            osc.stop();
            osc.disconnect();
          }
          mGain.disconnect();
        } catch {
          // Ignore already-stopped nodes
        }
      }, 90);
    }

    this.bassOsc = null;
    this.trebleOsc = null;
    this.bassGain = null;
    this.trebleGain = null;
    this.cymbalOscs = [];
    this.cymbalGains = [];
    this.masterGain = null;
  }
}

export const audioEngine = new AcousticAudioEngine();
