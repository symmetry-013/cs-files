export type SoundEffectName =
  | 'bullet'
  | 'solve_right'
  | 'solve_wrong'
  | 'verdict_yes'
  | 'verdict_no'
  | 'gunshot'
  | 'siren'
  | 'heartbeat'
  | 'phase'
  | 'chat'
  | 'victory'
  | 'defeat'
  | 'tick'
  | 'click';

class SoundController {
  private ctx: AudioContext | null = null;
  private muted = false;

  constructor() {
    try {
      const saved = localStorage.getItem('cs_files_muted');
      if (saved === '1') this.muted = true;
    } catch {
      // ignore storage errors
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public toggleMute(): boolean {
    this.muted = !this.muted;
    try {
      localStorage.setItem('cs_files_muted', this.muted ? '1' : '0');
    } catch {
      // ignore
    }
    return this.muted;
  }

  private getContext(): AudioContext | null {
    if (this.muted) return null;
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public play(type: SoundEffectName) {
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    if (type === 'bullet') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(95, now + 0.08);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
      return;
    }

    if (type === 'click') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(520, now);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.05);
      return;
    }

    if (type === 'chat') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, now);
      osc.frequency.exponentialRampToValueAtTime(880, now + 0.04);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.07);
      return;
    }

    if (type === 'tick') {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(940, now);
      gain.gain.setValueAtTime(0.035, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.03);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.035);
      return;
    }

    if (type === 'heartbeat') {
      // Tense lub-dub sniper tension heartbeat (3 beats)
      for (let b = 0; b < 3; b++) {
        const base = now + b * 0.9;
        [0, 0.18].forEach((offset, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(idx === 0 ? 72 : 58, base + offset);
          osc.frequency.exponentialRampToValueAtTime(34, base + offset + 0.14);
          gain.gain.setValueAtTime(idx === 0 ? 0.24 : 0.16, base + offset);
          gain.gain.exponentialRampToValueAtTime(0.001, base + offset + 0.16);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(base + offset);
          osc.stop(base + offset + 0.17);
        });
      }
      return;
    }

    if (type === 'gunshot') {
      // 1) Sharp rifle crack (bandpass white noise burst)
      const noise = ctx.createBufferSource();
      noise.buffer = this.createNoiseBuffer(ctx, 0.65);
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1400, now);
      filter.frequency.exponentialRampToValueAtTime(280, now + 0.45);
      filter.Q.setValueAtTime(0.8, now);
      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.55, now);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      noise.connect(filter);
      filter.connect(noiseGain);
      noiseGain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + 0.6);

      // 2) Heavy low sub-bass gunshot boom
      const boom = ctx.createOscillator();
      const boomGain = ctx.createGain();
      boom.type = 'triangle';
      boom.frequency.setValueAtTime(160, now);
      boom.frequency.exponentialRampToValueAtTime(28, now + 0.35);
      boomGain.gain.setValueAtTime(0.45, now);
      boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      boom.connect(boomGain);
      boomGain.connect(ctx.destination);
      boom.start(now);
      boom.stop(now + 0.4);

      // 3) Shattered glass high metallic shards
      [2800, 3550, 4200, 3100].forEach((freq, i) => {
        const shard = ctx.createOscillator();
        const sg = ctx.createGain();
        shard.type = 'sine';
        shard.frequency.setValueAtTime(freq, now + 0.08 + i * 0.045);
        sg.gain.setValueAtTime(0.06, now + 0.08 + i * 0.045);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.28 + i * 0.045);
        shard.connect(sg);
        sg.connect(ctx.destination);
        shard.start(now + 0.08 + i * 0.045);
        shard.stop(now + 0.3 + i * 0.045);
      });
      return;
    }

    if (type === 'siren') {
      // 1) Metallic dry-fire click ("แชะ!")
      const clickOsc = ctx.createOscillator();
      const clickGain = ctx.createGain();
      clickOsc.type = 'square';
      clickOsc.frequency.setValueAtTime(1900, now);
      clickOsc.frequency.exponentialRampToValueAtTime(420, now + 0.045);
      clickGain.gain.setValueAtTime(0.22, now);
      clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
      clickOsc.connect(clickGain);
      clickGain.connect(ctx.destination);
      clickOsc.start(now);
      clickOsc.stop(now + 0.065);

      // 2) Two-tone police siren sweep
      const sirenOsc = ctx.createOscillator();
      const sirenGain = ctx.createGain();
      sirenOsc.type = 'sawtooth';
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1400, now);

      const startAt = now + 0.18;
      sirenOsc.frequency.setValueAtTime(620, startAt);
      sirenOsc.frequency.linearRampToValueAtTime(980, startAt + 0.45);
      sirenOsc.frequency.linearRampToValueAtTime(620, startAt + 0.9);
      sirenOsc.frequency.linearRampToValueAtTime(980, startAt + 1.35);
      sirenOsc.frequency.linearRampToValueAtTime(620, startAt + 1.8);

      sirenGain.gain.setValueAtTime(0.001, startAt);
      sirenGain.gain.linearRampToValueAtTime(0.11, startAt + 0.08);
      sirenGain.gain.setValueAtTime(0.11, startAt + 1.5);
      sirenGain.gain.exponentialRampToValueAtTime(0.001, startAt + 1.9);

      sirenOsc.connect(lp);
      lp.connect(sirenGain);
      sirenGain.connect(ctx.destination);
      sirenOsc.start(startAt);
      sirenOsc.stop(startAt + 1.95);
      return;
    }

    if (type === 'verdict_yes' || type === 'solve_right' || type === 'victory') {
      [392, 493.88, 587.33, 783.99].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.075);
        gain.gain.setValueAtTime(0.13, now + i * 0.075);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.075 + 0.55);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.075);
        osc.stop(now + i * 0.075 + 0.6);
      });
      return;
    }

    if (type === 'verdict_no' || type === 'solve_wrong') {
      [185, 130].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + i * 0.13);
        gain.gain.setValueAtTime(0.13, now + i * 0.13);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.13 + 0.32);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.13);
        osc.stop(now + i * 0.13 + 0.35);
      });
      return;
    }

    if (type === 'phase') {
      [293.66, 349.23, 440].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + i * 0.06);
        gain.gain.setValueAtTime(0.08, now + i * 0.06);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.35);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.06);
        osc.stop(now + i * 0.06 + 0.38);
      });
      return;
    }

    if (type === 'defeat') {
      [220, 207.65, 164.81].forEach((freq, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + i * 0.16);
        gain.gain.setValueAtTime(0.08, now + i * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.16 + 0.45);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + i * 0.16);
        osc.stop(now + i * 0.16 + 0.5);
      });
    }
  }
}

export const soundFx = new SoundController();
