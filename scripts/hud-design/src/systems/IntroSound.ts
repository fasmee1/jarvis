import { mulberry32 } from '../core/coords';

/**
 * Industrial / high-tech sound design for the boot intro — relays, power
 * surges, servo motors, gear ratchets, hydraulics, steel clanks, a turbine
 * spool-up and a reactor hum. Synthesized live with the Web Audio API (no
 * audio files), heavy elements run through a saturation stage. Every cue is scheduled on the audio
 * clock, and the intro timeline reads its time from that same clock (see
 * `now()`), so picture and sound can never drift apart.
 *
 * A continuous drone + riser bed runs under the whole 7 s so the scenes feel
 * like one shot; the per-scene cues sit on top of it.
 */
export interface IntroCues {
  /** Times (s) each mechanical ring starts flying in and locks into place. */
  rings: { start: number; lock: number; pan: number }[];
}

interface EnvOpts {
  gain: number;
  attack?: number;
  /** Seconds the level is held before decaying. */
  hold?: number;
  pan?: number;
  /** Amount sent to the reverb (0..1). */
  send?: number;
  dest?: AudioNode;
}


export class IntroSound {
  readonly ctx: AudioContext;
  private master: GainNode;
  private dry: GainNode;
  private verb: ConvolverNode;
  /** Saturation bus: gives impacts, motors and the turbine their grit. */
  private drive: GainNode;
  private meter: AnalyserNode;
  private noiseBuf: AudioBuffer;
  private t0 = 0;
  private started = false;
  private closed = false;

  constructor() {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.knee.value = 10;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.25;
    this.master = ctx.createGain();
    this.master.gain.value = 0.85;
    this.master.connect(comp).connect(ctx.destination);
    this.meter = ctx.createAnalyser();
    this.meter.fftSize = 2048;
    comp.connect(this.meter);

    this.dry = ctx.createGain();
    this.dry.connect(this.master);

    // big, dark hall: generated impulse response
    this.verb = ctx.createConvolver();
    this.verb.buffer = this.impulse(2.4, 3.2); // dense steel hangar
    const verbOut = ctx.createGain();
    verbOut.gain.value = 0.55;
    const verbTone = ctx.createBiquadFilter();
    verbTone.type = 'lowpass';
    verbTone.frequency.value = 5200;
    this.verb.connect(verbTone).connect(verbOut).connect(this.master);

    this.drive = ctx.createGain();
    const shaper = ctx.createWaveShaper();
    shaper.curve = IntroSound.saturation(7);
    shaper.oversample = '4x';
    const driveOut = ctx.createGain();
    driveOut.gain.value = 0.55;
    const driveSend = ctx.createGain();
    driveSend.gain.value = 0.25;
    this.drive.connect(shaper).connect(driveOut).connect(this.master);
    driveOut.connect(driveSend).connect(this.verb);

    this.noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  /** Output RMS level (debug: proves sound is actually being produced). */
  level() {
    const buf = new Float32Array(this.meter.fftSize);
    this.meter.getFloatTimeDomainData(buf);
    let s = 0;
    for (const v of buf) s += v * v;
    return Math.sqrt(s / buf.length);
  }

  /** Master volume 0..1 (the app's boot volume). */
  setVolume(v: number) {
    this.master.gain.value = 0.85 * Math.max(0, Math.min(1, v));
  }

  get running() {
    return this.ctx.state === 'running';
  }

  /** Must be called from inside a user gesture when autoplay is blocked. */
  unlock() {
    return this.ctx.resume();
  }

  /** Seconds since the intro sound started (the intro's master clock). */
  now(): number | null {
    return this.started ? Math.max(0, this.ctx.currentTime - this.t0) : null;
  }

  /** Start the score; `offset` (s) joins mid-intro, skipping cues already past. */
  start(cues: IntroCues, offset = 0) {
    if (this.started || this.closed) return;
    this.started = true;
    this.t0 = this.ctx.currentTime + 0.06 - offset;
    this.score(cues);
  }

  private past(rel: number) {
    return this.t0 + rel < this.ctx.currentTime;
  }

  /** Fade everything out (skip / end of intro) and release the device. */
  fadeOut(seconds: number) {
    if (this.closed) return;
    this.closed = true;
    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.master.gain.value, now);
    this.master.gain.linearRampToValueAtTime(0, now + seconds);
    window.setTimeout(() => void this.ctx.close().catch(() => {}), (seconds + 0.2) * 1000);
  }

  dispose() {
    if (!this.closed) {
      this.closed = true;
      void this.ctx.close().catch(() => {});
    }
  }

  // ───────────────────────────── the score ─────────────────────────────
  private score(cues: IntroCues) {
    const rand = mulberry32(11);
    const rnd = (a: number, b: number) => a + (b - a) * rand();

    // ── BED (continuity): industrial drone, mains hum, turbine whine ──
    this.drone();
    this.mainsHum(0.43, 6.6);
    this.turbine();

    // ── 1 IGNITION: relays clack, arcs crackle, power surges in ──
    for (const at of [0.15, 0.3, 0.36]) this.relay(at, rnd(-0.3, 0.3));
    this.arc(0.14, 0.32, rand);
    this.impact(0.43, 1.0);
    this.tone('sawtooth', 32, 0.43, 0.45, { gain: 0.3, attack: 0.01, dest: this.drive }, 150); // surge
    this.noise(0.43, 1.5, { type: 'lowpass', f0: 6500, f1: 140, q: 0.8 }, { gain: 0.35, attack: 0.006, send: 0.5 });

    // ── 2 BOARD AWAKENS: computer data glitches + railguns down the axes ──
    for (let b = 0; b < 7; b++) {
      const at = rnd(0.95, 2.15);
      const n = 5 + Math.floor(rand() * 7);
      const freqs = Array.from({ length: n }, () => (rand() < 0.5 ? rnd(180, 600) : rnd(1200, 3800)));
      this.steps('square', freqs, at, rnd(0.022, 0.04), { gain: 0.022, pan: rnd(-0.8, 0.8), send: 0.2 }, 3200);
    }
    for (let i = 0; i < 22; i++) this.tick(rnd(1.0, 2.3), rnd(3000, 5500), 0.025, rnd(-0.9, 0.9));
    this.railgun(1.85, -0.8);
    this.railgun(1.875, 0.8);

    // ── 3 CIRCUIT NETWORK: charging coil + accelerating gear ratchet ──
    this.tone('sawtooth', 70, 2.05, 1.28, { gain: 0.09, attack: 1.2, dest: this.drive }, 330, { type: 'bandpass', f: 300, fEnd: 2600, q: 2 });
    let tt = 2.1;
    let gap = 0.075;
    let k = 0;
    while (tt < 3.25) {
      this.tick(tt, k % 4 === 0 ? 1500 : 3300, k % 4 === 0 ? 0.11 : 0.07, Math.sin(k * 0.9) * 0.5);
      tt += gap;
      gap = Math.max(0.02, gap * 0.93);
      k++;
    }
    this.noise(2.95, 0.6, { type: 'bandpass', f0: 6500, f1: 220, q: 1.3 }, { gain: 0.24, attack: 0.07, send: 0.35 }); // suction inward

    // ── 4 MECHANICAL ASSEMBLY: servo drive-in, steel clank on lock ──
    cues.rings.forEach((r, i) => {
      this.servo(r.start, r.lock, r.pan, 0.8 + (i % 3) * 0.18);
      this.clank(r.lock, 0.75 + (i % 4) * 0.13, r.pan * 0.6);
    });
    // targeting brackets: hydraulic press → slam
    this.servo(3.78, 4.1, 0, 0.55);
    this.noise(3.8, 0.3, { type: 'highpass', f0: 1800, f1: 5000, q: 0.7 }, { gain: 0.07, attack: 0.28 });
    this.impact(4.1, 0.7);
    this.clank(4.1, 0.5, 0);

    // ── 5 ENERGY IGNITION: turbine spool-up → detonation ──
    this.spool(4.15, 4.79);
    this.noise(4.35, 0.45, { type: 'highpass', f0: 2500, f1: 8000, q: 0.7 }, { gain: 0.16, attack: 0.44, send: 0.3 });
    for (let i = 0; i < 20; i++) {
      // dashes latch clockwise from 12 o'clock — pan follows them round
      this.latch(4.3 + ((i + 0.5) / 20) * 0.65, Math.sin((i / 20) * Math.PI * 2) * 0.85);
    }
    this.impact(4.8, 1.35);
    this.clank(4.8, 0.42, 0);
    this.noise(4.8, 2.2, { type: 'lowpass', f0: 9000, f1: 220, q: 0.6 }, { gain: 0.32, attack: 0.004, send: 0.7 });
    // needles: four servo zips out to orbit, then lock
    [-0.75, 0.75, -0.35, 0.35].forEach((p, i) => {
      this.tone('sawtooth', 260, 4.6 + i * 0.025, 0.42, { gain: 0.035, attack: 0.05, pan: p, dest: this.drive }, 1300, { type: 'bandpass', f: 900, fEnd: 3000, q: 4 });
      this.latch(5.02 + i * 0.022, p);
    });

    // ── 6 ONLINE: reactor settles, pressure release, system confirm ──
    this.reactor(4.8, 7.5);
    this.noise(5.3, 1.1, { type: 'highpass', f0: 3000, f1: 1800, q: 0.6 }, { gain: 0.1, attack: 0.015, pan: -0.6, send: 0.3 });
    this.noise(5.33, 1.1, { type: 'highpass', f0: 3200, f1: 1900, q: 0.6 }, { gain: 0.1, attack: 0.015, pan: 0.6, send: 0.3 });
    this.tone('sine', 62, 5.6, 0.7, { gain: 0.35, attack: 0.005 }, 44); // deep "thoom"
    this.steps('square', [330, 0, 660], 5.62, 0.055, { gain: 0.045, send: 0.35 }, 2200); // system confirm
  }

  // ───────────────────────────── instruments ─────────────────────────────
  private at(rel: number) {
    // joining mid-intro puts early cues before time 0 — Web Audio rejects
    // negative times, so clamp (those cues are skipped or already finished)
    return Math.max(0, this.t0 + rel);
  }

  /** Output chain: gain envelope → pan → destination + reverb send. */
  private voice(rel: number, dur: number, o: EnvOpts): GainNode {
    const ctx = this.ctx;
    const t = this.at(rel);
    const g = ctx.createGain();
    const attack = o.attack ?? 0.005;
    const hold = o.hold ?? 0;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(o.gain, 0.0002), t + attack);
    g.gain.setValueAtTime(Math.max(o.gain, 0.0002), t + attack + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, attack + hold + 0.01));
    let out: AudioNode = g;
    if (o.pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = o.pan;
      g.connect(p);
      out = p;
    }
    out.connect(o.dest ?? this.dry);
    if (o.send) {
      const s = ctx.createGain();
      s.gain.value = o.send;
      out.connect(s).connect(this.verb);
    }
    return g;
  }

  private filter(t: number, dur: number, f: Filt) {
    const bq = this.ctx.createBiquadFilter();
    bq.type = f.type;
    bq.Q.value = f.q ?? 0.7;
    bq.frequency.setValueAtTime(f.f, t);
    if (f.fEnd) bq.frequency.exponentialRampToValueAtTime(f.fEnd, t + dur);
    return bq;
  }

  private tone(type: OscillatorType, f: number, rel: number, dur: number, o: EnvOpts, fEnd?: number, filt?: Filt | number) {
    if (this.past(rel)) return;
    const ctx = this.ctx;
    const t = this.at(rel);
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f, t);
    if (fEnd) osc.frequency.exponentialRampToValueAtTime(fEnd, t + dur);
    const g = this.voice(rel, dur, o);
    if (filt) {
      const spec: Filt = typeof filt === 'number' ? { type: 'lowpass', f: filt } : filt;
      osc.connect(this.filter(t, dur, spec)).connect(g);
    } else osc.connect(g);
    osc.start(t);
    osc.stop(t + dur + 0.05);
    return osc;
  }

  /** Stepped pitch sequence (0 = rest): computer data / glitch / confirm. */
  private steps(type: OscillatorType, freqs: number[], rel: number, step: number, o: EnvOpts, lowpass: number) {
    if (this.past(rel)) return;
    const ctx = this.ctx;
    const t = this.at(rel);
    const dur = freqs.length * step;
    const osc = ctx.createOscillator();
    osc.type = type;
    const gate = ctx.createGain();
    freqs.forEach((f, i) => {
      osc.frequency.setValueAtTime(f || 100, t + i * step);
      gate.gain.setValueAtTime(f ? 1 : 0, t + i * step);
    });
    osc.connect(this.filter(t, dur, { type: 'lowpass', f: lowpass })).connect(gate).connect(this.voice(rel, dur + 0.02, { ...o, attack: 0.002, hold: dur - 0.01 }));
    osc.start(t);
    osc.stop(t + dur + 0.05);
  }

  private noise(rel: number, dur: number, f: { type: BiquadFilterType; f0: number; f1: number; q: number }, o: EnvOpts) {
    if (this.past(rel)) return;
    const ctx = this.ctx;
    const t = this.at(rel);
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    src.loop = true;
    src.connect(this.filter(t, dur, { type: f.type, f: f.f0, fEnd: f.f1, q: f.q })).connect(this.voice(rel, dur, o));
    src.start(t, Math.random());
    src.stop(t + dur + 0.05);
  }

  /** Short resonant click: gear tooth / data tick. */
  private tick(rel: number, f: number, gain: number, pan: number) {
    this.noise(rel, 0.014, { type: 'bandpass', f0: f, f1: f * 0.9, q: 9 }, { gain, attack: 0.001, pan });
  }

  /** Heavy relay / contactor closing. */
  private relay(rel: number, pan: number) {
    this.noise(rel, 0.035, { type: 'bandpass', f0: 2600, f1: 1600, q: 3 }, { gain: 0.35, attack: 0.001, pan });
    this.tone('square', 120, rel, 0.07, { gain: 0.22, attack: 0.001, pan, dest: this.drive }, 45, 1200);
  }

  /** Electrical arcing: a cluster of tiny crackles. */
  private arc(rel: number, dur: number, rand: () => number) {
    for (let i = 0; i < 16; i++) {
      const f = 2500 + rand() * 4500;
      this.noise(rel + rand() * dur, 0.006 + rand() * 0.012, { type: 'bandpass', f0: f, f1: f, q: 2 }, { gain: 0.06 + rand() * 0.14, attack: 0.0008, pan: rand() * 1.4 - 0.7 });
    }
  }

  /** Detonation-grade impact: clean sub + saturated body + crack. */
  private impact(rel: number, size: number) {
    this.tone('sine', 95, rel, 1.2 * size + 0.4, { gain: 0.75 * Math.min(size, 1.1), attack: 0.003, send: 0.25 }, 26);
    this.tone('sine', 140, rel, 0.35 * size, { gain: 0.5 * size, attack: 0.002, dest: this.drive }, 38);
    this.noise(rel, 0.18, { type: 'bandpass', f0: 1800, f1: 600, q: 0.9 }, { gain: 0.3 * size, attack: 0.001, send: 0.5 });
  }

  /** Steel struck hard: inharmonic partials (heavy plate ratios). */
  private steel(rel: number, f: number, gain: number, pan: number) {
    ([
      [1, 1, 0.45],
      [1.47, 0.7, 0.35],
      [2.09, 0.55, 0.28],
      [2.56, 0.4, 0.22],
      [3.39, 0.3, 0.15],
    ] as const).forEach(([r, g, d]) => this.tone('sine', f * r, rel, d, { gain: gain * g, attack: 0.001, pan, send: 0.55 }));
  }

  /** Mechanical lock: thump + saturated knock + latch + steel + hydraulic hiss. */
  private clank(rel: number, pitch: number, pan: number) {
    this.tone('sine', 115 * pitch, rel, 0.28, { gain: 0.5, attack: 0.002, pan }, 40 * pitch);
    this.tone('square', 85 * pitch, rel, 0.12, { gain: 0.16, attack: 0.001, pan, dest: this.drive }, 34 * pitch, 900);
    this.noise(rel, 0.025, { type: 'bandpass', f0: 3200, f1: 2200, q: 4 }, { gain: 0.28, attack: 0.0008, pan });
    this.steel(rel, 430 * pitch, 0.05, pan);
    this.noise(rel + 0.06, 0.32, { type: 'highpass', f0: 3500, f1: 5500, q: 0.6 }, { gain: 0.045, attack: 0.02, pan });
  }

  /** Tiny metal latch (dashes, needles). */
  private latch(rel: number, pan: number) {
    this.noise(rel, 0.012, { type: 'bandpass', f0: 4600, f1: 3800, q: 10 }, { gain: 0.09, attack: 0.0008, pan });
    this.tone('sine', 2350, rel, 0.06, { gain: 0.012, attack: 0.001, pan, send: 0.3 });
  }

  /** Servo motor driving a part into place (gear whine with tooth flutter). */
  private servo(rel0: number, rel1: number, pan: number, pitch: number) {
    const dur = rel1 - rel0;
    const osc = this.tone('sawtooth', 150 * pitch, rel0, dur + 0.04, { gain: 0.05, attack: dur * 0.5, hold: dur * 0.4, pan, dest: this.drive }, 430 * pitch, { type: 'bandpass', f: 700, fEnd: 1600, q: 3 });
    if (osc) {
      const t = this.at(rel0);
      const lfo = this.ctx.createOscillator();
      lfo.type = 'square';
      lfo.frequency.value = 38;
      const depth = this.ctx.createGain();
      depth.gain.value = 12 * pitch;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + dur + 0.1);
    }
    this.noise(rel0, dur + 0.03, { type: 'bandpass', f0: 350, f1: 2000, q: 2 }, { gain: 0.06, attack: dur * 0.85, pan, send: 0.2 });
  }

  private railgun(rel: number, pan: number) {
    this.tone('sawtooth', 110, rel, 0.32, { gain: 0.09, attack: 0.008, pan, dest: this.drive }, 2600, 5000);
    this.noise(rel, 0.3, { type: 'highpass', f0: 1500, f1: 6000, q: 0.7 }, { gain: 0.14, attack: 0.004, pan, send: 0.4 });
    this.steel(rel + 0.01, 780, 0.03, pan);
  }

  /** Turbine spool-up into the energy-ring detonation. */
  private spool(rel0: number, rel1: number) {
    if (this.past(rel0)) return;
    const ctx = this.ctx;
    const t0 = this.at(rel0);
    const t1 = this.at(rel1);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.13, t1 - 0.02);
    g.gain.linearRampToValueAtTime(0, t1 + 0.01);
    const trem = ctx.createGain();
    trem.gain.value = 0.6;
    const lfo = ctx.createOscillator();
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.4;
    lfo.frequency.setValueAtTime(9, t0);
    lfo.frequency.exponentialRampToValueAtTime(48, t1);
    lfo.connect(lfoDepth).connect(trem.gain);
    const lp = this.filter(t0, t1 - t0, { type: 'lowpass', f: 350, fEnd: 6500, q: 4 });
    trem.connect(lp).connect(g).connect(this.drive);
    for (const mul of [1, 1.01, 0.5]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(55 * mul, t0);
      o.frequency.exponentialRampToValueAtTime(520 * mul, t1);
      o.connect(trem);
      o.start(t0);
      o.stop(t1 + 0.05);
    }
    lfo.start(t0);
    lfo.stop(t1 + 0.05);
    this.tone('sine', 1100, rel0, rel1 - rel0, { gain: 0.03, attack: rel1 - rel0 - 0.02 }, 5600); // blade whine
  }

  /** Industrial drone bed: opens up over the shot, peaks at the detonation. */
  private drone() {
    const ctx = this.ctx;
    const t = (s: number) => this.at(s);
    const now = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t(0));
    g.gain.exponentialRampToValueAtTime(0.05, t(0.45));
    g.gain.linearRampToValueAtTime(0.1, t(2.0));
    g.gain.linearRampToValueAtTime(0.16, t(4.78));
    g.gain.linearRampToValueAtTime(0.06, t(5.4));
    g.gain.linearRampToValueAtTime(0.0001, t(7.6));
    const lp = this.filter(t(0), 2, { type: 'lowpass', f: 80, q: 5 });
    lp.frequency.exponentialRampToValueAtTime(300, t(2.0));
    lp.frequency.exponentialRampToValueAtTime(900, t(4.8));
    lp.frequency.exponentialRampToValueAtTime(200, t(6.5));
    lp.connect(g).connect(this.drive);
    for (const [type, f] of [
      ['sawtooth', 41.2],
      ['sawtooth', 41.45],
      ['square', 20.6],
    ] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = f;
      o.connect(lp);
      o.start(Math.max(t(0), now));
      o.stop(t(7.8));
    }
  }

  /** 50 Hz transformer hum under the board once power is on. */
  private mainsHum(rel0: number, rel1: number) {
    const ctx = this.ctx;
    const t0 = Math.max(this.at(rel0), ctx.currentTime);
    const t1 = this.at(rel1);
    if (t1 <= t0) return;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.035, t0 + 0.6);
    g.gain.setValueAtTime(0.035, t1 - 1.2);
    g.gain.exponentialRampToValueAtTime(0.0001, t1);
    const bp = this.filter(t0, 1, { type: 'bandpass', f: 220, q: 1.2 });
    bp.connect(g).connect(this.dry);
    const o = ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = 50;
    o.connect(bp);
    o.start(t0);
    o.stop(t1 + 0.05);
  }

  /** Turbine whine that spools up across the whole shot (continuity). */
  private turbine() {
    const ctx = this.ctx;
    const t = (s: number) => this.at(s);
    const start = Math.max(t(0.45), ctx.currentTime);
    if (start >= t(7.2)) return;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(260, t(0.45));
    o.frequency.exponentialRampToValueAtTime(900, t(3.0));
    o.frequency.exponentialRampToValueAtTime(2400, t(4.8));
    o.frequency.exponentialRampToValueAtTime(1500, t(6.0));
    const vib = ctx.createOscillator();
    vib.frequency.value = 5.5;
    const vibDepth = ctx.createGain();
    vibDepth.gain.value = 6;
    vib.connect(vibDepth).connect(o.frequency);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t(0.45));
    g.gain.exponentialRampToValueAtTime(0.012, t(1.5));
    g.gain.linearRampToValueAtTime(0.028, t(4.78));
    g.gain.linearRampToValueAtTime(0.014, t(5.5));
    g.gain.linearRampToValueAtTime(0.0001, t(7.2));
    const p = ctx.createStereoPanner();
    p.pan.value = 0.15;
    o.connect(g).connect(p).connect(this.dry);
    o.start(start);
    vib.start(start);
    o.stop(t(7.3));
    vib.stop(t(7.3));
  }

  /** Reactor core: low saturated throb that settles as the system comes online. */
  private reactor(rel0: number, rel1: number) {
    const ctx = this.ctx;
    const t0 = Math.max(this.at(rel0), ctx.currentTime);
    const t1 = this.at(rel1);
    if (t1 <= t0) return;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.25);
    g.gain.linearRampToValueAtTime(0.06, this.at(6.0));
    g.gain.linearRampToValueAtTime(0.0001, t1);
    const throb = ctx.createGain();
    throb.gain.value = 0.55;
    const lfo = ctx.createOscillator();
    lfo.frequency.setValueAtTime(3.2, t0);
    lfo.frequency.linearRampToValueAtTime(1.0, t1);
    const depth = ctx.createGain();
    depth.gain.value = 0.45;
    lfo.connect(depth).connect(throb.gain);
    const lp = this.filter(t0, t1 - t0, { type: 'lowpass', f: 900, fEnd: 220, q: 3 });
    throb.connect(lp).connect(g).connect(this.drive);
    for (const f of [55, 55.3, 82.4]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.connect(throb);
      o.start(t0);
      o.stop(t1 + 0.05);
    }
    lfo.start(t0);
    lfo.stop(t1 + 0.05);
  }

  private impulse(seconds: number, decay: number) {
    const rate = this.ctx.sampleRate;
    const len = Math.floor(rate * seconds);
    const buf = this.ctx.createBuffer(2, len, rate);
    for (let c = 0; c < 2; c++) {
      const d = buf.getChannelData(c);
      // early metallic reflections + dense tail
      for (let i = 0; i < len; i++) {
        const early = i < rate * 0.08 && i % Math.floor(rate * 0.011 + c * 37) < 30 ? 0.6 : 0;
        d[i] = ((Math.random() * 2 - 1) + early) * Math.pow(1 - i / len, decay);
      }
    }
    return buf;
  }

  private static saturation(k: number) {
    const n = 2048;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      curve[i] = ((1 + k) * x) / (1 + k * Math.abs(x));
    }
    return curve;
  }
}

interface Filt {
  type: BiquadFilterType;
  f: number;
  fEnd?: number;
  q?: number;
}
