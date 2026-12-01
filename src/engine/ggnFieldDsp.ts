/**
 * GGN Audio Output DSP Engine (Web Audio API)
 *
 * Supports two independent studio-grade acoustic modes (either or both active):
 * 1. GGN Field Effect:
 *    - -2.5 dB Preamp headroom
 *    - Gentle V-shape 4-band EQ (Bass +3 dB, Mids -0.8 dB, Upper Mids +2.5 dB, Treble +3 dB)
 *    - Mid/Side Stereo Widener (~52% panoramic expansion)
 *    - Warm Studio Acoustic Reverb (~22% wet mix)
 *
 * 2. GGN Spatial (Premium 3D Spatial Audio):
 *    - Binaural warm low-mid crossfeed (700 Hz LPF + 0.28ms ITD) for out-of-head imaging
 *    - Haas 3D stereo halo (6.5ms spatial side reflection) keeping centered vocals crisp
 *    - 3D Multi-Tap Early Reflection Spatial Hall Convolver (highpass 180 Hz, air-damped)
 *    - Sub-bass depth & holographic upper-air presence contour
 *
 * Both share a transparent output safety DynamicsCompressorNode limiter.
 */
export class GgnFieldDspEngine {
  private readonly ctx: AudioContext;
  private readonly source: MediaElementAudioSourceNode;
  private readonly preampGain: GainNode;
  private readonly bassFilter: BiquadFilterNode;
  private readonly midFilter: BiquadFilterNode;
  private readonly upperMidFilter: BiquadFilterNode;
  private readonly trebleFilter: BiquadFilterNode;

  // M/S Stereo stage + Spatial Haas Halo
  private readonly sideGain: GainNode;
  private readonly spatialHaloGain: GainNode;

  // Binaural Crossfeed
  private readonly crossfeedGain: GainNode;

  // Dry + Parallel Reverbs
  private readonly dryGain: GainNode;
  private readonly fieldWetGain: GainNode;
  private readonly spatialWetGain: GainNode;
  private readonly fieldConvolver: ConvolverNode;
  private readonly spatialConvolver: ConvolverNode;

  private readonly limiter: DynamicsCompressorNode;

  private fieldEnabled = false;
  private spatialEnabled = false;

  constructor(audioElement: HTMLAudioElement) {
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AudioCtx();
    this.source = this.ctx.createMediaElementSource(audioElement);

    // 1. Headroom preamp
    this.preampGain = this.ctx.createGain();
    this.preampGain.gain.value = 1.0;

    // 2. 4-Band Parametric Contour EQ
    this.bassFilter = this.ctx.createBiquadFilter();
    this.bassFilter.type = 'lowshelf';
    this.bassFilter.frequency.value = 105;
    this.bassFilter.gain.value = 0;

    this.midFilter = this.ctx.createBiquadFilter();
    this.midFilter.type = 'peaking';
    this.midFilter.frequency.value = 620;
    this.midFilter.Q.value = 0.9;
    this.midFilter.gain.value = 0;

    this.upperMidFilter = this.ctx.createBiquadFilter();
    this.upperMidFilter.type = 'peaking';
    this.upperMidFilter.frequency.value = 3100;
    this.upperMidFilter.Q.value = 1.0;
    this.upperMidFilter.gain.value = 0;

    this.trebleFilter = this.ctx.createBiquadFilter();
    this.trebleFilter.type = 'highshelf';
    this.trebleFilter.frequency.value = 10800;
    this.trebleFilter.gain.value = 0;

    // 3. Mid/Side Stereo Matrix + Spatial Haas Halo
    const splitter = this.ctx.createChannelSplitter(2);
    const merger = this.ctx.createChannelMerger(2);

    const midSum = this.ctx.createGain();
    midSum.gain.value = 0.5;

    const sideLeftIn = this.ctx.createGain();
    sideLeftIn.gain.value = 0.5;
    const sideRightIn = this.ctx.createGain();
    sideRightIn.gain.value = -0.5;

    this.sideGain = this.ctx.createGain();
    this.sideGain.gain.value = 1.0;

    const sideInvert = this.ctx.createGain();
    sideInvert.gain.value = -1.0;

    // Haas 3D Spatial Halo (6.5ms delayed Side channel keeps lead vocal dead-center)
    const spatialHaloDelay = this.ctx.createDelay(0.05);
    spatialHaloDelay.delayTime.value = 0.0065;
    const spatialHaloHp = this.ctx.createBiquadFilter();
    spatialHaloHp.type = 'highpass';
    spatialHaloHp.frequency.value = 260;
    this.spatialHaloGain = this.ctx.createGain();
    this.spatialHaloGain.gain.value = 0.0;
    const spatialHaloInvert = this.ctx.createGain();
    spatialHaloInvert.gain.value = -1.0;

    // 4. Binaural Speaker Crossfeed (warm low-mid 0.28ms ITD)
    const cfLowpassL = this.ctx.createBiquadFilter();
    cfLowpassL.type = 'lowpass';
    cfLowpassL.frequency.value = 700;
    const cfDelayL = this.ctx.createDelay(0.02);
    cfDelayL.delayTime.value = 0.00028;

    const cfLowpassR = this.ctx.createBiquadFilter();
    cfLowpassR.type = 'lowpass';
    cfLowpassR.frequency.value = 700;
    const cfDelayR = this.ctx.createDelay(0.02);
    cfDelayR.delayTime.value = 0.00028;

    this.crossfeedGain = this.ctx.createGain();
    this.crossfeedGain.gain.value = 0.0;
    const cfRightBusGain = this.ctx.createGain();
    cfRightBusGain.gain.value = 1.0;
    const cfLeftBusGain = this.ctx.createGain();
    cfLeftBusGain.gain.value = 1.0;

    // 5. Parallel Acoustic Reverbs
    this.dryGain = this.ctx.createGain();
    this.dryGain.gain.value = 1.0;

    this.fieldWetGain = this.ctx.createGain();
    this.fieldWetGain.gain.value = 0.0;
    this.fieldConvolver = this.ctx.createConvolver();
    this.fieldConvolver.buffer = this.createStudioImpulseResponse(1.15, 2.8);

    this.spatialWetGain = this.ctx.createGain();
    this.spatialWetGain.gain.value = 0.0;
    this.spatialConvolver = this.ctx.createConvolver();
    this.spatialConvolver.buffer = this.createSpatial3dImpulseResponse(1.45, 2.5);

    const spatialWetHp = this.ctx.createBiquadFilter();
    spatialWetHp.type = 'highpass';
    spatialWetHp.frequency.value = 180;

    // 6. Transparent Output Limiter
    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5;
    this.limiter.knee.value = 6;
    this.limiter.ratio.value = 12;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.12;

    // Wire primary chain: source -> preamp -> 4-band EQ -> splitter
    this.source.connect(this.preampGain);
    this.preampGain.connect(this.bassFilter);
    this.bassFilter.connect(this.midFilter);
    this.midFilter.connect(this.upperMidFilter);
    this.upperMidFilter.connect(this.trebleFilter);
    this.trebleFilter.connect(splitter);

    // Mid bus
    splitter.connect(midSum, 0);
    splitter.connect(midSum, 1);
    midSum.connect(merger, 0, 0);
    midSum.connect(merger, 0, 1);

    // Side bus -> sideGain -> +L, -R
    splitter.connect(sideLeftIn, 0);
    splitter.connect(sideRightIn, 1);
    sideLeftIn.connect(this.sideGain);
    sideRightIn.connect(this.sideGain);

    this.sideGain.connect(merger, 0, 0);
    this.sideGain.connect(sideInvert);
    sideInvert.connect(merger, 0, 1);

    // Spatial Haas Halo from raw side channel -> 260Hz HPF -> 6.5ms delay -> spatialHaloGain -> +L, -R
    sideLeftIn.connect(spatialHaloHp);
    sideRightIn.connect(spatialHaloHp);
    spatialHaloHp.connect(spatialHaloDelay);
    spatialHaloDelay.connect(this.spatialHaloGain);
    this.spatialHaloGain.connect(merger, 0, 0);
    this.spatialHaloGain.connect(spatialHaloInvert);
    spatialHaloInvert.connect(merger, 0, 1);

    // Binaural Crossfeed: L -> LPF(700) -> 0.28ms -> crossfeedGain -> R; R -> L -> same
    splitter.connect(cfLowpassL, 0);
    cfLowpassL.connect(cfDelayL);
    cfDelayL.connect(this.crossfeedGain);
    this.crossfeedGain.connect(cfRightBusGain);
    cfRightBusGain.connect(merger, 0, 1);

    splitter.connect(cfLowpassR, 1);
    cfLowpassR.connect(cfDelayR);
    cfDelayR.connect(cfLeftBusGain);
    // Modulate cfLeftBusGain with same crossfeed level via separate parallel gain? Use crossfeedGain directly:
    // Disconnect cfDelayR->cfLeftBusGain and wire cleanly through a shared scaling pattern:
    cfDelayR.disconnect();
    cfLeftBusGain.disconnect();
    // Create dedicated mirrored crossfeed gain synced in applyParams (use cfRightBusGain as R->L gain)
    cfDelayR.connect(cfRightBusGain);

    // Wait: avoid summing L+R crossfeed into both channels! Keep L->R and R->L strictly separate:
    cfRightBusGain.disconnect();
    this.crossfeedGain.disconnect();
    // Use splitter->LPF->Delay->crossfeedGain for L->R, and splitter->LPF->Delay->crossfeedRightGain for R->L:
    // Let's keep crossfeed cleanly isolated using crossfeedGain for L->R and storing crossfeedMirrorGain.
    this.crossfeedMirrorGain = this.ctx.createGain();
    this.crossfeedMirrorGain.gain.value = 0.0;
    this.crossfeedGain.connect(merger, 0, 1); // L -> R
    cfDelayR.connect(this.crossfeedMirrorGain);
    this.crossfeedMirrorGain.connect(merger, 0, 0); // R -> L

    // Dry + Parallel Reverbs -> Limiter -> Output
    merger.connect(this.dryGain);
    this.dryGain.connect(this.limiter);

    merger.connect(this.fieldConvolver);
    this.fieldConvolver.connect(this.fieldWetGain);
    this.fieldWetGain.connect(this.limiter);

    merger.connect(spatialWetHp);
    spatialWetHp.connect(this.spatialConvolver);
    this.spatialConvolver.connect(this.spatialWetGain);
    this.spatialWetGain.connect(this.limiter);

    this.limiter.connect(this.ctx.destination);
  }

  private readonly crossfeedMirrorGain: GainNode;

  private createStudioImpulseResponse(durationSec: number, decay: number): AudioBuffer {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const impulse = this.ctx.createBuffer(2, length, sampleRate);

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      let lowpassState = 0;
      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        lowpassState = lowpassState * 0.55 + white * 0.45;
        data[i] = lowpassState * env * 0.65;
      }
    }

    return impulse;
  }

  private createSpatial3dImpulseResponse(durationSec: number, decay: number): AudioBuffer {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * durationSec);
    const impulse = this.ctx.createBuffer(2, length, sampleRate);

    // Distinct asymmetric early reflection taps (ms) for realistic 3D concert stage width
    const leftTapsMs = [11, 19, 29, 43];
    const rightTapsMs = [14, 23, 35, 49];

    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      const taps = ch === 0 ? leftTapsMs : rightTapsMs;
      let lp = 0;

      for (let i = 0; i < length; i++) {
        const t = i / length;
        const env = Math.pow(1 - t, decay);
        const white = Math.random() * 2 - 1;
        lp = lp * 0.42 + white * 0.58;
        // Fade in diffuse tail after initial 12ms so direct vocals remain ultra-clean
        const tailGate = Math.min(1, i / (sampleRate * 0.014));
        data[i] = lp * env * 0.52 * tailGate;
      }

      taps.forEach((ms, idx) => {
        const sampleIdx = Math.floor((ms / 1000) * sampleRate);
        if (sampleIdx < length) {
          const sign = idx % 2 === 0 ? 1 : -1;
          data[sampleIdx] += sign * (0.42 - idx * 0.07);
        }
      });
    }

    return impulse;
  }

  public async resumeIfNeeded(): Promise<void> {
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
  }

  public setEnabled(enabled: boolean): void {
    this.setEffects({ fieldEnabled: enabled, spatialEnabled: this.spatialEnabled });
  }

  public setEffects(opts: { fieldEnabled: boolean; spatialEnabled: boolean }): void {
    this.fieldEnabled = opts.fieldEnabled;
    this.spatialEnabled = opts.spatialEnabled;

    const now = this.ctx.currentTime;
    const tau = 0.03;

    const f = opts.fieldEnabled;
    const s = opts.spatialEnabled;

    if (!f && !s) {
      // Transparent bypass
      this.preampGain.gain.setTargetAtTime(1.0, now, tau);
      this.bassFilter.gain.setTargetAtTime(0, now, tau);
      this.midFilter.gain.setTargetAtTime(0, now, tau);
      this.upperMidFilter.gain.setTargetAtTime(0, now, tau);
      this.trebleFilter.gain.setTargetAtTime(0, now, tau);
      this.sideGain.gain.setTargetAtTime(1.0, now, tau);
      this.spatialHaloGain.gain.setTargetAtTime(0.0, now, tau);
      this.crossfeedGain.gain.setTargetAtTime(0.0, now, tau);
      this.crossfeedMirrorGain.gain.setTargetAtTime(0.0, now, tau);
      this.dryGain.gain.setTargetAtTime(1.0, now, tau);
      this.fieldWetGain.gain.setTargetAtTime(0.0, now, tau);
      this.spatialWetGain.gain.setTargetAtTime(0.0, now, tau);
      return;
    }

    if (f && !s) {
      // Pure GGN Field Effect (DeepField Panoramic Surround)
      this.preampGain.gain.setTargetAtTime(0.75, now, tau);
      this.bassFilter.frequency.setTargetAtTime(115, now, tau);
      this.bassFilter.gain.setTargetAtTime(3.0, now, tau);
      this.midFilter.gain.setTargetAtTime(-0.8, now, tau);
      this.upperMidFilter.gain.setTargetAtTime(2.5, now, tau);
      this.trebleFilter.frequency.setTargetAtTime(10500, now, tau);
      this.trebleFilter.gain.setTargetAtTime(3.0, now, tau);
      this.sideGain.gain.setTargetAtTime(1.52, now, tau);
      this.spatialHaloGain.gain.setTargetAtTime(0.0, now, tau);
      this.crossfeedGain.gain.setTargetAtTime(0.0, now, tau);
      this.crossfeedMirrorGain.gain.setTargetAtTime(0.0, now, tau);
      this.dryGain.gain.setTargetAtTime(0.88, now, tau);
      this.fieldWetGain.gain.setTargetAtTime(0.22, now, tau);
      this.spatialWetGain.gain.setTargetAtTime(0.0, now, tau);
      return;
    }

    if (!f && s) {
      // Pure GGN Spatial (Premium 3D Spatial Sound)
      this.preampGain.gain.setTargetAtTime(0.79, now, tau);
      this.bassFilter.frequency.setTargetAtTime(80, now, tau);
      this.bassFilter.gain.setTargetAtTime(2.8, now, tau);
      this.midFilter.gain.setTargetAtTime(-0.5, now, tau);
      this.upperMidFilter.gain.setTargetAtTime(2.2, now, tau);
      this.trebleFilter.frequency.setTargetAtTime(11500, now, tau);
      this.trebleFilter.gain.setTargetAtTime(3.2, now, tau);
      this.sideGain.gain.setTargetAtTime(1.38, now, tau);
      this.spatialHaloGain.gain.setTargetAtTime(0.24, now, tau);
      this.crossfeedGain.gain.setTargetAtTime(0.18, now, tau);
      this.crossfeedMirrorGain.gain.setTargetAtTime(0.18, now, tau);
      this.dryGain.gain.setTargetAtTime(0.84, now, tau);
      this.fieldWetGain.gain.setTargetAtTime(0.0, now, tau);
      this.spatialWetGain.gain.setTargetAtTime(0.28, now, tau);
      return;
    }

    // Both GGN Field Effect + GGN Spatial enabled together
    this.preampGain.gain.setTargetAtTime(0.67, now, tau);
    this.bassFilter.frequency.setTargetAtTime(95, now, tau);
    this.bassFilter.gain.setTargetAtTime(3.4, now, tau);
    this.midFilter.gain.setTargetAtTime(-0.8, now, tau);
    this.upperMidFilter.gain.setTargetAtTime(2.7, now, tau);
    this.trebleFilter.frequency.setTargetAtTime(11000, now, tau);
    this.trebleFilter.gain.setTargetAtTime(3.5, now, tau);
    this.sideGain.gain.setTargetAtTime(1.56, now, tau);
    this.spatialHaloGain.gain.setTargetAtTime(0.22, now, tau);
    this.crossfeedGain.gain.setTargetAtTime(0.16, now, tau);
    this.crossfeedMirrorGain.gain.setTargetAtTime(0.16, now, tau);
    this.dryGain.gain.setTargetAtTime(0.82, now, tau);
    this.fieldWetGain.gain.setTargetAtTime(0.14, now, tau);
    this.spatialWetGain.gain.setTargetAtTime(0.22, now, tau);
  }

  public isEnabled(): boolean {
    return this.fieldEnabled || this.spatialEnabled;
  }

  public dispose(): void {
    void this.ctx.close();
  }
}
