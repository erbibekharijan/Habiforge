class ProceduralSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambientStarted = false;
  private ambientGain: GainNode | null = null;
  private ambientNodes: AudioNode[] = [];
  private muted = false;

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(mute: boolean): void {
    this.muted = mute;
    if (this.ctx && this.masterGain) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(mute ? 0 : 0.72, now, 0.04);
      if (!mute && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (!mute && !this.ambientStarted) {
        this.startAmbientHum();
      }
    }
  }

  public toggleMute(): boolean {
    const next = !this.muted;
    this.setMuted(next);
    if (!next) {
      this.unlock();
    }
    return next;
  }

  public unlock(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    if (!this.ambientStarted) {
      this.startAmbientHum();
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.72;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createFilteredNoiseBuffer(this.ctx);
    }
    return this.ctx;
  }

  private createFilteredNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const duration = 2;
    const length = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);

    // Filtered pink/brown hybrid noise for crisp pneumatic & mechanical transients
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.963 * b1 + white * 0.2965164;
      b2 = 0.57 * b2 + white * 1.0526913;
      const pink = (b0 + b1 + b2 + white * 0.1848) * 0.14;
      lastOut = (lastOut + 0.04 * white) / 1.04;
      data[i] = Math.max(-1, Math.min(1, pink * 0.65 + lastOut * 1.4));
    }
    return buffer;
  }

  private startAmbientHum(): void {
    if (this.ambientStarted || !this.ctx || !this.masterGain) return;
    this.ambientStarted = true;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const humOut = ctx.createGain();
    humOut.gain.setValueAtTime(0.0001, now);
    humOut.gain.linearRampToValueAtTime(0.045, now + 2.4);
    humOut.connect(this.masterGain);
    this.ambientGain = humOut;

    // 48 Hz fundamental hull resonance
    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(48, now);
    const subGain = ctx.createGain();
    subGain.gain.value = 0.55;
    subOsc.connect(subGain);
    subGain.connect(humOut);
    subOsc.start(now);

    // 72 Hz low-passed triangle modulated by 0.08 Hz LFO
    const triOsc = ctx.createOscillator();
    triOsc.type = 'triangle';
    triOsc.frequency.setValueAtTime(72, now);
    const triFilter = ctx.createBiquadFilter();
    triFilter.type = 'lowpass';
    triFilter.frequency.setValueAtTime(140, now);
    triFilter.Q.value = 1.2;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(0.08, now);
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 42;
    lfo.connect(lfoGain);
    lfoGain.connect(triFilter.frequency);

    const triGain = ctx.createGain();
    triGain.gain.value = 0.35;
    triOsc.connect(triFilter);
    triFilter.connect(triGain);
    triGain.connect(humOut);
    triOsc.start(now);
    lfo.start(now);

    // 260 Hz bandpass air circulation noise
    if (this.noiseBuffer) {
      const airSrc = ctx.createBufferSource();
      airSrc.buffer = this.noiseBuffer;
      airSrc.loop = true;
      const airFilter = ctx.createBiquadFilter();
      airFilter.type = 'bandpass';
      airFilter.frequency.setValueAtTime(260, now);
      airFilter.Q.value = 1.8;
      const airGain = ctx.createGain();
      airGain.gain.value = 0.22;
      airSrc.connect(airFilter);
      airFilter.connect(airGain);
      airGain.connect(humOut);
      airSrc.start(now);
      this.ambientNodes.push(airSrc, airFilter, airGain);
    }

    this.ambientNodes.push(subOsc, subGain, triOsc, triFilter, triGain, lfo, lfoGain, humOut);
  }

  public playMechanicalLatch(moduleIndex: number): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const pitchScale = 1 + (moduleIndex - 2.5) * 0.045;

    // 1. Short 210->115 Hz triangle servo whirr (55ms)
    const servo = ctx.createOscillator();
    servo.type = 'triangle';
    servo.frequency.setValueAtTime(210 * pitchScale, now);
    servo.frequency.exponentialRampToValueAtTime(115 * pitchScale, now + 0.055);
    const servoGain = ctx.createGain();
    servoGain.gain.setValueAtTime(0.0001, now);
    servoGain.gain.linearRampToValueAtTime(0.07, now + 0.008);
    servoGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.06);
    servo.connect(servoGain);
    servoGain.connect(this.masterGain);
    servo.start(now);
    servo.stop(now + 0.065);

    // 2. 135->52 Hz sine body thud
    const thud = ctx.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(135 * pitchScale, now + 0.026);
    thud.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    const thudGain = ctx.createGain();
    thudGain.gain.setValueAtTime(0.0001, now + 0.026);
    thudGain.gain.linearRampToValueAtTime(0.14, now + 0.032);
    thudGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12);
    thud.connect(thudGain);
    thudGain.connect(this.masterGain);
    thud.start(now + 0.026);
    thud.stop(now + 0.13);

    // 3. 1850 Hz high-Q bandpass noise snap at +32ms
    if (this.noiseBuffer) {
      const snap = ctx.createBufferSource();
      snap.buffer = this.noiseBuffer;
      const snapFilter = ctx.createBiquadFilter();
      snapFilter.type = 'bandpass';
      snapFilter.frequency.setValueAtTime(1850 * pitchScale, now + 0.032);
      snapFilter.Q.value = 6.5;
      const snapGain = ctx.createGain();
      snapGain.gain.setValueAtTime(0.0001, now + 0.032);
      snapGain.gain.linearRampToValueAtTime(0.12, now + 0.036);
      snapGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
      snap.connect(snapFilter);
      snapFilter.connect(snapGain);
      snapGain.connect(this.masterGain);
      snap.start(now + 0.032, Math.random() * 0.5, 0.06);
    }
  }

  public playScatterSweep(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;

    const now = ctx.currentTime;

    // Bandpass noise sweep: 520 -> 1950 -> 420 Hz over 650ms
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 2.4;
      bp.frequency.setValueAtTime(520, now);
      bp.frequency.exponentialRampToValueAtTime(1950, now + 0.24);
      bp.frequency.exponentialRampToValueAtTime(420, now + 0.65);

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.085, now + 0.14);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.66);

      noise.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.masterGain);
      noise.start(now, Math.random() * 0.4, 0.7);
    }

    // Soft 110 Hz & 165 Hz sine harmonic shimmer rising 1.18x
    [110, 165].forEach((freq, i) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.18, now + 0.62);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, now);
      g.gain.linearRampToValueAtTime(i === 0 ? 0.045 : 0.03, now + 0.12);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.65);

      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now);
      osc.stop(now + 0.68);
    });
  }

  public playTick(isSelect: boolean): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';

    if (isSelect) {
      osc.frequency.setValueAtTime(1480, now);
      osc.frequency.exponentialRampToValueAtTime(760, now + 0.018);
    } else {
      osc.frequency.setValueAtTime(2100, now);
      osc.frequency.exponentialRampToValueAtTime(1280, now + 0.018);
    }

    const gain = ctx.createGain();
    const peak = isSelect ? 0.055 : 0.028;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.024);
  }

  public playLaunchSwell(): void {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const now = ctx.currentTime;
    const chordFilter = ctx.createBiquadFilter();
    chordFilter.type = 'lowpass';
    chordFilter.frequency.setValueAtTime(180, now);
    chordFilter.frequency.exponentialRampToValueAtTime(1400, now + 0.78);
    chordFilter.Q.value = 1.6;

    const chordGain = ctx.createGain();
    chordGain.gain.setValueAtTime(0.0001, now);
    chordGain.gain.linearRampToValueAtTime(0.16, now + 0.28);
    chordGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.92);

    chordFilter.connect(chordGain);
    chordGain.connect(this.masterGain);

    [55, 82.5, 110].forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = idx === 1 ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.5, now + 0.78);
      const voiceGain = ctx.createGain();
      voiceGain.gain.value = idx === 0 ? 0.45 : 0.28;
      osc.connect(voiceGain);
      voiceGain.connect(chordFilter);
      osc.start(now);
      osc.stop(now + 0.95);
    });

    if (this.noiseBuffer) {
      const whoosh = ctx.createBufferSource();
      whoosh.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(300, now);
      bp.frequency.exponentialRampToValueAtTime(2400, now + 0.88);
      bp.Q.value = 1.2;

      const wGain = ctx.createGain();
      wGain.gain.setValueAtTime(0.0001, now);
      wGain.gain.linearRampToValueAtTime(0.11, now + 0.32);
      wGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.9);

      whoosh.connect(bp);
      bp.connect(wGain);
      wGain.connect(this.masterGain);
      whoosh.start(now, 0, 0.95);
    }
  }

  public dispose(): void {
    this.ambientNodes.forEach((n) => {
      if ('stop' in n && typeof (n as AudioScheduledSourceNode).stop === 'function') {
        try {
          (n as AudioScheduledSourceNode).stop();
        } catch {
          // ignore if already stopped
        }
      }
      try {
        n.disconnect();
      } catch {
        // ignore
      }
    });
    this.ambientNodes = [];
    this.ambientStarted = false;
    if (this.ambientGain) {
      this.ambientGain.disconnect();
      this.ambientGain = null;
    }
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

export const soundEngine = new ProceduralSoundEngine();
