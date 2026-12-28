import { useGameStore } from './store';
import { liveTelemetry } from './telemetry';

function makeSoftClipCurve(amount = 2.2): Float32Array<ArrayBuffer> {
  const samples = 256;
  const ab = new ArrayBuffer(samples * 4);
  const curve = new Float32Array(ab);
  for (let i = 0; i < samples; i++) {
    const x = (i * 2) / samples - 1;
    curve[i] = Math.tanh(x * amount) / Math.tanh(amount);
  }
  return curve;
}

class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private engineGain: GainNode | null = null;
  private engineDriveGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;

  private oscSub: OscillatorNode | null = null;
  private oscPrimary: OscillatorNode | null = null;
  private oscOver: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;

  private noiseBuffer: AudioBuffer | null = null;
  private screechGain: GainNode | null = null;
  private nitroGain: GainNode | null = null;
  private ambientGain: GainNode | null = null;

  private sirenOsc: OscillatorNode | null = null;
  private sirenGain: GainNode | null = null;
  private hornOscA: OscillatorNode | null = null;
  private hornOscB: OscillatorNode | null = null;
  private hornGain: GainNode | null = null;
  private surfaceGravelGain: GainNode | null = null;
  private radioGain: GainNode | null = null;
  private radioTimerId: ReturnType<typeof setInterval> | null = null;
  private radioStep = 0;

  private initialized = false;
  private subscribed = false;
  private lastLockBeepAt = 0;
  private lastGear = 'N';
  private lastThrottle = 0;
  private lastFlutterAt = 0;

  public init(): void {
    if (this.initialized || typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    this.masterGain = ctx.createGain();
    this.engineGain = ctx.createGain();
    this.engineDriveGain = ctx.createGain();
    this.sfxGain = ctx.createGain();

    this.engineDriveGain.gain.value = 0.25;
    this.engineDriveGain.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);
    this.sfxGain.connect(this.masterGain);
    this.masterGain.connect(ctx.destination);

    // Warm GT Motorsport Engine Synth:
    // Smooth Butterworth low-pass + soft-clipper saturator eliminates raw sawtooth harshness
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 210;
    this.engineFilter.Q.value = 0.72;

    const shaper = ctx.createWaveShaper();
    shaper.curve = makeSoftClipCurve(1.85);
    shaper.oversample = '2x';

    const subGain = ctx.createGain();
    subGain.gain.value = 0.65;
    const priGain = ctx.createGain();
    priGain.gain.value = 0.48;
    const overGain = ctx.createGain();
    overGain.gain.value = 0.16; // gentle exhaust growl only

    this.oscSub = ctx.createOscillator();
    this.oscSub.type = 'sine';
    this.oscSub.frequency.value = 28;

    this.oscPrimary = ctx.createOscillator();
    this.oscPrimary.type = 'triangle';
    this.oscPrimary.frequency.value = 56;

    this.oscOver = ctx.createOscillator();
    this.oscOver.type = 'sawtooth';
    this.oscOver.frequency.value = 84;

    this.oscSub.connect(subGain);
    this.oscPrimary.connect(priGain);
    this.oscOver.connect(overGain);

    subGain.connect(shaper);
    priGain.connect(shaper);
    overGain.connect(shaper);
    shaper.connect(this.engineFilter);
    this.engineFilter.connect(this.engineDriveGain);

    this.oscSub.start();
    this.oscPrimary.start();
    this.oscOver.start();

    const bufferSize = ctx.sampleRate * 2;
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = noiseBuffer;

    // Softened Tire Drift Scrub (bandpass tuned away from grating treble)
    const screechSource = ctx.createBufferSource();
    screechSource.buffer = noiseBuffer;
    screechSource.loop = true;
    const screechBand = ctx.createBiquadFilter();
    screechBand.type = 'bandpass';
    screechBand.frequency.value = 880;
    screechBand.Q.value = 2.8;
    this.screechGain = ctx.createGain();
    this.screechGain.gain.value = 0;
    screechSource.connect(screechBand);
    screechBand.connect(this.screechGain);
    this.screechGain.connect(this.sfxGain);
    screechSource.start();

    // Nitro Boost Jet Whoosh
    const nitroSource = ctx.createBufferSource();
    nitroSource.buffer = noiseBuffer;
    nitroSource.loop = true;
    const nitroFilter = ctx.createBiquadFilter();
    nitroFilter.type = 'bandpass';
    nitroFilter.frequency.value = 420;
    nitroFilter.Q.value = 0.9;
    this.nitroGain = ctx.createGain();
    this.nitroGain.gain.value = 0;
    nitroSource.connect(nitroFilter);
    nitroFilter.connect(this.nitroGain);
    this.nitroGain.connect(this.sfxGain);
    nitroSource.start();

    // Soft Aerodynamic Road/Wind Rush at High Speed
    const ambientSource = ctx.createBufferSource();
    ambientSource.buffer = noiseBuffer;
    ambientSource.loop = true;
    const ambientFilter = ctx.createBiquadFilter();
    ambientFilter.type = 'lowpass';
    ambientFilter.frequency.value = 160;
    this.ambientGain = ctx.createGain();
    this.ambientGain.gain.value = 0;
    ambientSource.connect(ambientFilter);
    ambientFilter.connect(this.ambientGain);
    this.ambientGain.connect(this.sfxGain);
    ambientSource.start();

    // Soft Distant Police Siren (active ONLY during active chases)
    this.sirenOsc = ctx.createOscillator();
    this.sirenOsc.type = 'sine';
    this.sirenOsc.frequency.value = 560;
    this.sirenGain = ctx.createGain();
    this.sirenGain.gain.value = 0;
    this.sirenOsc.connect(this.sirenGain);
    this.sirenGain.connect(this.sfxGain);
    this.sirenOsc.start();

    // Dual-Tone GT Automotive Horn
    this.hornGain = ctx.createGain();
    this.hornGain.gain.value = 0;
    this.hornOscA = ctx.createOscillator();
    this.hornOscA.type = 'triangle';
    this.hornOscA.frequency.value = 392;
    this.hornOscB = ctx.createOscillator();
    this.hornOscB.type = 'sawtooth';
    this.hornOscB.frequency.value = 494;
    const hornFilter = ctx.createBiquadFilter();
    hornFilter.type = 'lowpass';
    hornFilter.frequency.value = 1150;
    this.hornOscA.connect(hornFilter);
    this.hornOscB.connect(hornFilter);
    hornFilter.connect(this.hornGain);
    this.hornGain.connect(this.sfxGain);
    this.hornOscA.start();
    this.hornOscB.start();

    // Surface-specific gravel/dirt/sand tire crunch
    const gravelSource = ctx.createBufferSource();
    gravelSource.buffer = noiseBuffer;
    gravelSource.loop = true;
    const gravelFilter = ctx.createBiquadFilter();
    gravelFilter.type = 'bandpass';
    gravelFilter.frequency.value = 260;
    gravelFilter.Q.value = 0.85;
    this.surfaceGravelGain = ctx.createGain();
    this.surfaceGravelGain.gain.value = 0;
    gravelSource.connect(gravelFilter);
    gravelFilter.connect(this.surfaceGravelGain);
    this.surfaceGravelGain.connect(this.sfxGain);
    gravelSource.start();

    // Procedural Car Radio Bus
    this.radioGain = ctx.createGain();
    this.radioGain.gain.value = 0;
    this.radioGain.connect(this.masterGain);
    this.startRadioSequencer();

    this.initialized = true;

    if (!this.subscribed) {
      this.subscribed = true;
      useGameStore.subscribe((state) => {
        if (state.screen !== 'playing' || state.paused || state.muted) {
          this.silenceGameplay();
        } else {
          this.syncVolumes();
        }
      });
    }

    this.syncVolumes();
  }

  public resume(): void {
    if (!this.initialized) this.init();
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  public silenceGameplay(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    this.engineGain?.gain.setTargetAtTime(0, now, 0.015);
    this.screechGain?.gain.setTargetAtTime(0, now, 0.015);
    this.nitroGain?.gain.setTargetAtTime(0, now, 0.015);
    this.ambientGain?.gain.setTargetAtTime(0, now, 0.015);
    this.surfaceGravelGain?.gain.setTargetAtTime(0, now, 0.015);
    this.sirenGain?.gain.setTargetAtTime(0, now, 0.015);
    this.hornGain?.gain.setTargetAtTime(0, now, 0.012);
    this.radioGain?.gain.setTargetAtTime(0, now, 0.03);
  }

  private startRadioSequencer(): void {
    if (this.radioTimerId) return;
    const scales: Record<'synthwave' | 'apex_bass' | 'chill', number[]> = {
      synthwave: [110, 130.81, 146.83, 164.81, 196, 220, 164.81, 130.81],
      apex_bass: [82.41, 82.41, 98, 110, 82.41, 123.47, 110, 98],
      chill: [146.83, 174.61, 220, 261.63, 220, 196, 174.61, 146.83],
    };
    this.radioTimerId = setInterval(() => {
      if (!this.ctx || !this.radioGain) return;
      const { screen, paused, muted, radioStation, radioVolume } = useGameStore.getState();
      if (screen !== 'playing' || paused || muted || radioStation === 'off') {
        this.radioGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
        return;
      }
      this.radioGain.gain.setTargetAtTime(radioVolume * 0.24, this.ctx.currentTime, 0.05);
      const notes = scales[radioStation];
      const freq = notes[this.radioStep % notes.length];
      const now = this.ctx.currentTime;

      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = radioStation === 'chill' ? 'sine' : radioStation === 'apex_bass' ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(freq * (this.radioStep % 4 === 0 ? 1 : 2), now);
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(radioStation === 'chill' ? 620 : 1250, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.22, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(filter);
      filter.connect(g);
      g.connect(this.radioGain);
      osc.start(now);
      osc.stop(now + 0.24);
      this.radioStep += 1;
    }, 240);
  }

  public setHorn(active: boolean): void {
    if (!this.initialized || !this.ctx || !this.hornGain) return;
    const { screen, paused, muted } = useGameStore.getState();
    const shouldPlay = active && screen === 'playing' && !paused && !muted;
    this.hornGain.gain.setTargetAtTime(shouldPlay ? 0.16 : 0, this.ctx.currentTime, 0.02);
  }

  public playGearShift(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain) return;
    if (useGameStore.getState().muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.085);
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  public playTurboFlutter(): void {
    if (!this.initialized || !this.ctx || !this.sfxGain || !this.noiseBuffer) return;
    if (useGameStore.getState().muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastFlutterAt < 700) return;
    this.lastFlutterAt = nowMs;

    const now = this.ctx.currentTime;
    const nSrc = this.ctx.createBufferSource();
    nSrc.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(1450, now);
    bp.frequency.exponentialRampToValueAtTime(680, now + 0.22);
    bp.Q.value = 3.2;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.07, now + 0.03);
    gain.gain.linearRampToValueAtTime(0.02, now + 0.08);
    gain.gain.linearRampToValueAtTime(0.055, now + 0.13);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    nSrc.connect(bp);
    bp.connect(gain);
    gain.connect(this.sfxGain);
    nSrc.start(now);
    nSrc.stop(now + 0.25);
  }

  public syncVolumes(): void {
    if (!this.ctx || !this.masterGain || !this.engineGain || !this.sfxGain) return;
    const { masterVolume, engineVolume, sfxVolume, muted, paused, screen } =
      useGameStore.getState();
    const activePlay = screen === 'playing' && !paused;
    const master = muted ? 0 : masterVolume;
    const now = this.ctx.currentTime;

    this.masterGain.gain.setTargetAtTime(master, now, 0.03);
    this.sfxGain.gain.setTargetAtTime(sfxVolume, now, 0.03);

    if (!activePlay || muted) {
      this.silenceGameplay();
      return;
    }

    this.engineGain.gain.setTargetAtTime(engineVolume * 0.42, now, 0.05);
  }

  public updateVehicleAudio(
    rpm: number,
    throttle: number,
    isDrifting: boolean,
    isNitro: boolean,
    speedKmh: number,
    gear = '1'
  ): void {
    if (
      !this.initialized ||
      !this.ctx ||
      !this.oscPrimary ||
      !this.oscSub ||
      !this.oscOver ||
      !this.engineFilter ||
      !this.engineDriveGain
    ) {
      return;
    }

    const { screen, paused, muted, wantedLevel, mode } = useGameStore.getState();
    if (screen !== 'playing' || paused || muted) {
      this.silenceGameplay();
      return;
    }

    if (gear !== this.lastGear && gear !== 'N' && this.lastGear !== 'N' && throttle > 0.15) {
      this.playGearShift();
    }
    if (this.lastThrottle > 0.45 && throttle <= 0.1 && rpm > 4200) {
      this.playTurboFlutter();
    }
    this.lastGear = gear;
    this.lastThrottle = throttle;

    const now = this.ctx.currentTime;
    const rpmNorm = Math.max(0, Math.min(1, (rpm - 800) / 7600));
    const ts = Math.max(0.24, Math.min(1, liveTelemetry.timeScale));
    const slowMoPitch = 0.44 + 0.56 * ts;
    const baseFreq = (42 + rpmNorm * 136) * slowMoPitch;

    // Quiet warm idle purr at standstill; rich punchy swell under acceleration
    const activePresence = (0.24 + Math.abs(throttle) * 0.48 + rpmNorm * 0.34) * (0.55 + 0.45 * ts);
    this.engineDriveGain.gain.setTargetAtTime(0.28 * activePresence, now, 0.06);

    this.oscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.04);
    this.oscPrimary.frequency.setTargetAtTime(baseFreq, now, 0.04);
    this.oscOver.frequency.setTargetAtTime(baseFreq * 1.5, now, 0.04);

    // Filter opens cleanly under load rather than buzzing harshly (dips deep during slow-mo)
    this.engineFilter.frequency.setTargetAtTime(
      (145 + Math.abs(throttle) * 260 + rpmNorm * 420) * slowMoPitch,
      now,
      0.05
    );

    if (this.screechGain) {
      const surfaceScreechScale = liveTelemetry.surface === 'ice' ? 0.45 : 1.0;
      const targetScreech =
        isDrifting && speedKmh > 30 ? Math.min(0.085, (speedKmh / 200) * 0.085) * surfaceScreechScale : 0;
      this.screechGain.gain.setTargetAtTime(targetScreech, now, 0.05);
    }
    if (this.surfaceGravelGain) {
      const isLooseSurface =
        liveTelemetry.surface === 'dirt' ||
        liveTelemetry.surface === 'sand' ||
        liveTelemetry.surface === 'grass';
      const targetGravel = isLooseSurface && speedKmh > 14 ? Math.min(0.11, (speedKmh / 140) * 0.11) : 0;
      this.surfaceGravelGain.gain.setTargetAtTime(targetGravel, now, 0.06);
    }
    if (this.nitroGain) {
      this.nitroGain.gain.setTargetAtTime(isNitro ? 0.12 : 0, now, 0.05);
    }
    if (this.ambientGain) {
      const roadWind = speedKmh > 65 ? Math.min(0.04, ((speedKmh - 65) / 240) * 0.04) : 0;
      this.ambientGain.gain.setTargetAtTime(roadWind, now, 0.09);
    }
    if (this.sirenOsc && this.sirenGain) {
      if (mode === 'open_world' && wantedLevel > 0) {
        const sweep = 540 + Math.sin(performance.now() * 0.005) * 140;
        this.sirenOsc.frequency.setTargetAtTime(sweep, now, 0.04);
        this.sirenGain.gain.setTargetAtTime(0.024, now, 0.08);
      } else {
        this.sirenGain.gain.setTargetAtTime(0, now, 0.04);
      }
    }
  }

  public playUiClick(): void {
    this.resume();
    if (!this.ctx || !this.sfxGain) return;
    if (useGameStore.getState().muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(340, now + 0.032);
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.038);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.04);
  }

  public playMachineGun(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(155 + Math.random() * 30, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.05);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playMissileLaunch(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(310, now);
    osc.frequency.exponentialRampToValueAtTime(85, now + 0.34);
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.4);
  }

  public playLockBeep(locked: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const nowMs = performance.now();
    const interval = locked ? 210 : 400;
    if (nowMs - this.lastLockBeepAt < interval) return;
    this.lastLockBeepAt = nowMs;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(locked ? 1040 : 720, now);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playExplosion(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(22, now + 0.65);
    gain.gain.setValueAtTime(0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.7);

    if (this.noiseBuffer) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const lpf = this.ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(480, now);
      lpf.frequency.exponentialRampToValueAtTime(70, now + 0.55);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(0.28, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
      nSrc.connect(lpf);
      lpf.connect(nGain);
      nGain.connect(this.sfxGain);
      nSrc.start(now);
      nSrc.stop(now + 0.6);
    }
  }

  public playImpact(intensity = 0.6): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.36, Math.max(0.1, intensity * 0.3));

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(108, now);
    osc.frequency.exponentialRampToValueAtTime(24, now + 0.16);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.19);

    if (this.noiseBuffer) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const bpf = this.ctx.createBiquadFilter();
      bpf.type = 'bandpass';
      bpf.frequency.value = 540;
      bpf.Q.value = 1.2;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(vol * 0.5, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      nSrc.connect(bpf);
      bpf.connect(nGain);
      nGain.connect(this.sfxGain);
      nSrc.start(now);
      nSrc.stop(now + 0.15);
    }
  }

  public playCountdownBeep(go: boolean): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(go ? 880 : 440, now);
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + (go ? 0.32 : 0.18));
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.34);
  }

  public playPickup(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    // Rich celebratory stunt/repair chord (C5 -> G5 harmonic chime)
    for (const [freq, delay] of [
      [523.25, 0],
      [783.99, 0.06],
    ]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + delay);
      gain.gain.setValueAtTime(0.09, now + delay);
      gain.gain.exponentialRampToValueAtTime(0.001, now + delay + 0.22);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now + delay);
      osc.stop(now + delay + 0.24);
    }
  }

  public playNitro(intensity = 1): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(360, now + 0.22);
    gain.gain.setValueAtTime(Math.min(0.14, 0.1 * intensity), now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.27);
  }

  /**
   * Exhilarating arcade stunt completion sweep + harmonic synth chord + cinematic time-warp drop.
   */
  public playStunt(kind: 'air' | 'flip' | 'donut' | 'drift' | 'ring' | 'speed' = 'air'): void {
    if (!this.ctx || !this.sfxGain) return;
    if (useGameStore.getState().muted) return;
    const now = this.ctx.currentTime;

    const isSlowMoStunt = kind === 'flip' || kind === 'air' || kind === 'ring';
    const notes = isSlowMoStunt
      ? [523.25, 659.25, 783.99, 1046.5, 1318.5]
      : [440, 554.37, 659.25];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = isSlowMoStunt ? 'sine' : 'triangle';
      const t0 = now + i * 0.055;
      osc.frequency.setValueAtTime(freq, t0);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.04, t0 + (isSlowMoStunt ? 0.36 : 0.24));
      g.gain.setValueAtTime(0.001, t0);
      g.gain.linearRampToValueAtTime(isSlowMoStunt ? 0.13 : 0.09, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + (isSlowMoStunt ? 0.44 : 0.28));
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(t0);
      osc.stop(t0 + 0.48);
    });

    if (isSlowMoStunt) {
      const bass = this.ctx.createOscillator();
      const bg = this.ctx.createGain();
      bass.type = 'sine';
      bass.frequency.setValueAtTime(160, now);
      bass.frequency.exponentialRampToValueAtTime(46, now + 0.52);
      bg.gain.setValueAtTime(0.16, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.58);
      bass.connect(bg);
      bg.connect(this.sfxGain);
      bass.start(now);
      bass.stop(now + 0.62);
    }

    if (this.noiseBuffer) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(340, now);
      bp.frequency.exponentialRampToValueAtTime(2100, now + 0.34);
      bp.Q.value = 1.5;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.09, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      nSrc.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      nSrc.start(now);
      nSrc.stop(now + 0.4);
    }
  }

  /**
   * Deep atmospheric rolling thunderstorm crack & sub rumble.
   */
  public playThunder(): void {
    if (!this.ctx || !this.sfxGain || useGameStore.getState().muted) return;
    const now = this.ctx.currentTime;

    const sub = this.ctx.createOscillator();
    const sg = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(68, now);
    sub.frequency.exponentialRampToValueAtTime(24, now + 1.8);
    sg.gain.setValueAtTime(0.001, now);
    sg.gain.linearRampToValueAtTime(0.28, now + 0.08);
    sg.gain.exponentialRampToValueAtTime(0.001, now + 2.1);
    sub.connect(sg);
    sg.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 2.2);

    if (this.noiseBuffer) {
      const nSrc = this.ctx.createBufferSource();
      nSrc.buffer = this.noiseBuffer;
      nSrc.playbackRate.value = 0.38;
      const lpf = this.ctx.createBiquadFilter();
      lpf.type = 'lowpass';
      lpf.frequency.setValueAtTime(950, now);
      lpf.frequency.exponentialRampToValueAtTime(110, now + 2.3);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.001, now);
      ng.gain.linearRampToValueAtTime(0.32, now + 0.05);
      ng.gain.setValueAtTime(0.22, now + 0.5);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 2.5);
      nSrc.connect(lpf);
      lpf.connect(ng);
      ng.connect(this.sfxGain);
      nSrc.start(now);
      nSrc.stop(now + 2.6);
    }
  }

  /**
   * High-speed (>100 km/h) cinematic slow-motion crash soundscape:
   * stretched sub-bass time-dilation drop + deep metallic crunch + debris shatter.
   */
  public playSlowMoCrash(intensity = 0.85): void {
    if (!this.ctx || !this.sfxGain) return;
    if (useGameStore.getState().muted) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.45, Math.max(0.22, intensity * 0.4));

    // 1. Sub-bass time-warp "BWAAAM" drop
    const subOsc = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    subOsc.type = 'sawtooth';
    subOsc.frequency.setValueAtTime(125, now);
    subOsc.frequency.exponentialRampToValueAtTime(24, now + 1.35);
    const subFilter = this.ctx.createBiquadFilter();
    subFilter.type = 'lowpass';
    subFilter.frequency.setValueAtTime(420, now);
    subFilter.frequency.exponentialRampToValueAtTime(65, now + 1.3);
    subGain.gain.setValueAtTime(vol * 0.9, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.45);
    subOsc.connect(subFilter);
    subFilter.connect(subGain);
    subGain.connect(this.sfxGain);
    subOsc.start(now);
    subOsc.stop(now + 1.5);

    // 2. Heavy punch thump
    const kickOsc = this.ctx.createOscillator();
    const kickGain = this.ctx.createGain();
    kickOsc.type = 'sine';
    kickOsc.frequency.setValueAtTime(140, now);
    kickOsc.frequency.exponentialRampToValueAtTime(28, now + 0.38);
    kickGain.gain.setValueAtTime(vol * 1.15, now);
    kickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
    kickOsc.connect(kickGain);
    kickGain.connect(this.sfxGain);
    kickOsc.start(now);
    kickOsc.stop(now + 0.45);

    // 3. Stretched metallic crunch & shattering glass over 1.2s
    if (this.noiseBuffer) {
      const crunchSrc = this.ctx.createBufferSource();
      crunchSrc.buffer = this.noiseBuffer;
      crunchSrc.playbackRate.setValueAtTime(0.95, now);
      crunchSrc.playbackRate.exponentialRampToValueAtTime(0.32, now + 0.9);
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(1150, now);
      bp.frequency.exponentialRampToValueAtTime(160, now + 1.15);
      bp.Q.value = 1.1;
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(vol * 0.85, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 1.25);
      crunchSrc.connect(bp);
      bp.connect(nGain);
      nGain.connect(this.sfxGain);
      crunchSrc.start(now);
      crunchSrc.stop(now + 1.3);
    }
  }
}

export const audioEngine = new ProceduralAudioEngine();
