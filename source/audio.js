/* Field Command sound. Every sound is synthesised with Web Audio; there are no audio files. */
(function (root) {
  'use strict';
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  // Filtered noise keeps only a slice of its energy; this restores a comparable loudness.
  const bandGain = (type, frequency, q) => type === 'highpass' ? 1.2
    : clamp(Math.sqrt(22050 / Math.max(40, type === 'lowpass' ? frequency : frequency / Math.max(.3, q))), 1, 7);

  // Horn and bugle calls: [semitones above the root, start, length] per note.
  const CALLS = {
    begin: {drums: [0, .42, .84], notes: [[0, .84, .5], [7, 1.45, .9]]},
    charge: {notes: [[0, 0, .09], [4, .13, .09], [7, .26, .09], [12, .39, .55]]},
    routEnemy: {notes: [[7, 0, .14], [12, .19, .4]], peak: .8},
    routOurs: {notes: [[3, 0, .2], [0, .27, .5]], peak: .8},
    rallyOurs: {drums: [0], notes: [[0, 0, .09], [5, .13, .09], [7, .26, .35]], peak: .8},
    rallyEnemy: {drums: [0, .16], notes: [], peak: .7},
    generalEnemy: {drums: [0, .25], notes: [[0, 0, .18], [7, .25, .18], [12, .5, .6]]},
    generalOurs: {drums: [0], notes: [[0, 0, .45], [-2, .6, .45], [-5, 1.2, .9]]},
    collapseEnemy: {drums: [0, .2, .4], notes: [[0, 0, .16], [4, .2, .16], [7, .4, .16], [12, .6, .9]]},
    collapseOurs: {drums: [0], notes: [[-5, 0, .7], [-7, .85, 1.1]]},
    objectiveOurs: {roll: .5, notes: [[7, .5, .18], [12, .74, .5]]},
    objectiveEnemy: {roll: .35, notes: [[0, .35, .3], [-4, .7, .6]]},
    victory: {drums: [0, .6, 1.12], notes: [[0, 0, .16], [4, .2, .16], [7, .4, .16], [12, .6, .28], [7, .95, .12], [12, 1.12, 1.1]]},
    defeat: {drums: [0, 1.4], notes: [[0, 0, .55], [-1, .7, .55], [-5, 1.4, 1.4]]},
    draw: {drums: [0, .6], notes: [[0, 0, .45], [0, .6, .9]]}
  };

  class BattleAudio {
    constructor(options = {}) {
      this.Context = options.Context || root.AudioContext || root.webkitAudioContext || null;
      this.ctx = options.context || null;
      this.volume = options.volume ?? .7;
      this.muted = !!options.muted;
      this.style = 'horn';
      this.random = options.random || Math.random;
      this.seen = new Set(); this.last = {}; this.ends = []; this.clock = 0;
      this.beat = {hoof: 0, march: 0, stride: 0};
      this.played = 0;
      if (this.ctx) this._build();
    }

    get available() { return !!(this.ctx || this.Context); }
    get ready() { return !!this.master; }

    // Browsers only start audio from a user gesture, so the app calls this on the first click or key.
    unlock() {
      if (!this.available) return false;
      try {
        if (!this.ctx) { this.ctx = new this.Context(); this._build(); }
        if (this.ctx.state === 'suspended' && this.ctx.resume) this.ctx.resume();
      } catch (error) { this.Context = null; this.ctx = null; this.master = null; return false; }
      return true;
    }

    setMuted(muted) {
      this.muted = !!muted;
      if (this.master) this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, .03);
    }

    setVolume(volume) {
      this.volume = clamp(volume, 0, 1);
      if (this.master && !this.muted) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, .03);
    }

    // 'horn' for the ancient and medieval fields, 'bugle' with drums for gunpowder armies.
    setStyle(style) { this.style = style === 'bugle' ? 'bugle' : 'horn'; }

    // Forget which effects have sounded, e.g. for a new battle or when a replay starts.
    reset() { this.seen.clear(); this.clock = 0; this.last = {}; }

    _build() {
      const c = this.ctx;
      this.master = c.createGain(); this.master.gain.value = this.muted ? 0 : this.volume;
      const squash = c.createDynamicsCompressor();
      squash.threshold.value = -16; squash.knee.value = 12; squash.ratio.value = 5; squash.attack.value = .004; squash.release.value = .2;
      this.master.connect(squash); squash.connect(c.destination);
      const length = Math.floor(c.sampleRate * 2), buffer = c.createBuffer(1, length, c.sampleRate), data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = this.random() * 2 - 1;
      this.noise = buffer;
      // Open air: a short decaying burst of noise used as a reverb impulse.
      const tail = Math.floor(c.sampleRate * 1.5), impulse = c.createBuffer(2, tail, c.sampleRate);
      for (let channel = 0; channel < 2; channel++) {
        const d = impulse.getChannelData(channel);
        for (let i = 0; i < tail; i++) d[i] = (this.random() * 2 - 1) * Math.pow(1 - i / tail, 3.2);
      }
      this.air = c.createConvolver(); this.air.buffer = impulse;
      const wet = c.createGain(); wet.gain.value = .3; this.air.connect(wet); wet.connect(this.master);
      // Continuous beds whose levels follow the battle.
      this.beds = {
        wind: this._bed('lowpass', 420, .4, .8, .13),
        din: this._bed('bandpass', 760, .7, 1.1, .9),
        steel: this._bed('bandpass', 3100, 1.4, 1.37, 2.3),
        rumble: this._bed('lowpass', 110, .5, .6, 1.3)
      };
    }

    _bed(type, frequency, q, rate, swell) {
      const c = this.ctx, source = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain();
      source.buffer = this.noise; source.loop = true; source.playbackRate.value = rate;
      filter.type = type; filter.frequency.value = frequency; filter.Q.value = q; gain.gain.value = 0;
      const boost = c.createGain(); boost.gain.value = bandGain(type, frequency, q);
      // A slow swell keeps the bed from sounding like steady hiss.
      const lfo = c.createOscillator(), depth = c.createGain();
      lfo.frequency.value = swell; depth.gain.value = boost.gain.value * .35;
      lfo.connect(depth); depth.connect(boost.gain); lfo.start();
      source.connect(filter); filter.connect(boost); boost.connect(gain); gain.connect(this.master); source.start();
      return gain;
    }

    // A bus for one sound: stereo position plus a share sent to the open-air tail.
    _out(pan = 0, send = 0) {
      const c = this.ctx, bus = c.createGain();
      let end = bus;
      if (pan && c.createStereoPanner) { const p = c.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); bus.connect(p); end = p; }
      end.connect(this.master);
      if (send > 0) { const s = c.createGain(); s.gain.value = send; end.connect(s); s.connect(this.air); }
      return bus;
    }

    _shape(param, t, attack, decay, peak, hold = 0) {
      param.setValueAtTime(.0001, t);
      param.linearRampToValueAtTime(Math.max(.0002, peak), t + attack);
      if (hold) param.setValueAtTime(Math.max(.0002, peak), t + attack + hold);
      param.exponentialRampToValueAtTime(.0001, t + attack + hold + decay);
    }

    _noise(out, t, o) {
      const c = this.ctx, source = c.createBufferSource(), filter = c.createBiquadFilter(), gain = c.createGain();
      const attack = o.attack || .004, end = t + attack + o.decay;
      source.buffer = this.noise; source.loop = true; source.playbackRate.value = o.rate || 1;
      filter.type = o.type || 'bandpass'; filter.Q.value = o.q ?? 1;
      filter.frequency.setValueAtTime(o.freq, t);
      if (o.to) filter.frequency.exponentialRampToValueAtTime(o.to, end);
      this._shape(gain.gain, t, attack, o.decay, o.peak * bandGain(filter.type, o.to ? Math.sqrt(o.freq * o.to) : o.freq, filter.Q.value));
      source.connect(filter); filter.connect(gain); gain.connect(out);
      source.start(t, this.random() * 1.4); source.stop(end + .05);
      this.ends.push(end);
    }

    _tone(out, t, o) {
      const c = this.ctx, osc = c.createOscillator(), gain = c.createGain();
      const attack = o.attack || .004, hold = o.hold || 0, end = t + attack + hold + o.decay;
      osc.type = o.wave || 'sine'; osc.frequency.setValueAtTime(o.freq, t);
      if (o.to) osc.frequency.exponentialRampToValueAtTime(o.to, t + (o.glide || o.decay));
      let node = osc;
      if (o.cutoff) {
        const filter = c.createBiquadFilter(); filter.type = 'lowpass'; filter.Q.value = .8;
        filter.frequency.setValueAtTime(o.cutoff * .45, t); filter.frequency.linearRampToValueAtTime(o.cutoff, t + attack + .05);
        osc.connect(filter); node = filter;
      }
      this._shape(gain.gain, t, attack, o.decay, o.peak, hold);
      node.connect(gain); gain.connect(out);
      osc.start(t); osc.stop(end + .05);
      this.ends.push(end);
    }

    _prune(now) { if (this.ends.length > 24) this.ends = this.ends.filter(end => end > now); }

    // True while there is room for another sound; keeps a fast battle from stacking hundreds of voices.
    _room(kind, gap) {
      const now = this.ctx.currentTime;
      this._prune(now);
      if (this.ends.length > 110) return false;
      if (now - (this.last[kind] ?? -9) < gap) return false;
      this.last[kind] = now;
      return true;
    }

    _arrows(out, t, level, flight) {
      this._noise(out, t, {type: 'highpass', freq: 5200, q: .5, attack: .02, decay: .12, peak: .05 * level});
      this._noise(out, t, {type: 'bandpass', freq: 2600, to: 900, q: 1.6, attack: .12, decay: .75, peak: .2 * level});
      for (let i = 0; i < 6; i++) this._noise(out, t + flight + i * .035 + this.random() * .05, {type: 'lowpass', freq: 520, q: .7, decay: .07, peak: .1 * level});
    }

    _muskets(out, t, level) {
      const shots = 8 + Math.floor(this.random() * 6);
      for (let i = 0; i < shots; i++) {
        const at = t + Math.pow(this.random(), 1.6) * .42;
        this._noise(out, at, {type: 'bandpass', freq: 1500 + this.random() * 1400, q: .8, decay: .07 + this.random() * .05, peak: .2 * level});
        this._noise(out, at, {type: 'lowpass', freq: 240, q: .6, decay: .12, peak: .2 * level});
      }
      this._noise(out, t + .05, {type: 'lowpass', freq: 700, to: 220, q: .5, attack: .05, decay: .9, peak: .07 * level});
    }

    _cannon(out, t, level, flight) {
      this._tone(out, t, {freq: 120, to: 36, glide: .45, decay: .85, peak: .7 * level});
      this._noise(out, t, {type: 'lowpass', freq: 900, to: 160, q: .5, decay: .5, peak: .5 * level});
      this._noise(out, t + .08, {type: 'lowpass', freq: 240, q: .4, attack: .1, decay: 1.5, peak: .15 * level});
      this._noise(out, t + flight, {type: 'lowpass', freq: 320, q: .6, decay: .3, peak: .2 * level});
    }

    _clash(out, t, level, charge) {
      const hits = 2 + Math.floor(this.random() * 3);
      for (let i = 0; i < hits; i++) {
        const at = t + i * (.05 + this.random() * .09), pitch = 1700 + this.random() * 2600;
        this._tone(out, at, {wave: 'triangle', freq: pitch, decay: .07 + this.random() * .08, peak: .07 * level});
        this._tone(out, at, {freq: pitch * 1.51, decay: .05, peak: .04 * level});
        this._noise(out, at, {type: 'bandpass', freq: 3600, q: 2, decay: .04, peak: .08 * level});
      }
      if (charge) {
        this._noise(out, t, {type: 'lowpass', freq: 190, q: .6, decay: .4, peak: .4 * level});
        this._noise(out, t + .03, {type: 'bandpass', freq: 650, to: 480, q: 1.1, attack: .12, decay: .8, peak: .16 * level});
      }
    }

    _horn(out, t, frequency, length, peak) {
      const bugle = this.style === 'bugle';
      for (const detune of [1, 1.004]) {
        this._tone(out, t, {wave: bugle ? 'square' : 'sawtooth', freq: frequency * detune, attack: bugle ? .03 : .07, hold: length, decay: .22,
          peak: peak * (bugle ? .32 : .5), cutoff: bugle ? 2300 : 950});
      }
      if (!bugle) this._tone(out, t, {freq: frequency / 2, attack: .08, hold: length, decay: .25, peak: peak * .4});
    }

    _drum(out, t, peak, pitch = 92) {
      this._tone(out, t, {freq: pitch * 1.9, to: pitch, glide: .09, decay: .32, peak});
      this._noise(out, t, {type: 'lowpass', freq: 380, q: .6, decay: .11, peak: peak * .5});
    }

    _snare(out, t, peak) {
      this._noise(out, t, {type: 'highpass', freq: 1800, q: .6, decay: .09, peak});
      this._tone(out, t, {wave: 'triangle', freq: 210, decay: .07, peak: peak * .6});
    }

    // Play a named call or interface cue. Returns true when something was scheduled.
    cue(name, delay = 0) {
      if (!this.master) return false;
      const t = this.ctx.currentTime + delay;
      if (name === 'order' || name === 'select' || name === 'pause' || name === 'deploy') {
        if (!this._room(name, .05)) return false;
        const out = this._out(0, 0);
        if (name === 'order') { this._drum(out, t, .16, 120); this._drum(out, t + .09, .12, 150); }
        else if (name === 'deploy') this._noise(out, t, {type: 'lowpass', freq: 300, q: .7, decay: .12, peak: .12});
        else this._noise(out, t, {type: 'bandpass', freq: name === 'select' ? 1900 : 900, q: 3, decay: .035, peak: name === 'select' ? .025 : .05});
        this.played++;
        return true;
      }
      const call = CALLS[name];
      if (!call || !this._room('call:' + name, 1.1)) return false;
      const out = this._out(0, .55), bugle = this.style === 'bugle', base = bugle ? 392 : 196, level = (call.peak || 1) * .2;
      for (const at of call.drums || []) bugle ? this._snare(out, t + at, .22) : this._drum(out, t + at, .34);
      if (call.roll) for (let at = 0; at < call.roll; at += .055) bugle ? this._snare(out, t + at, .09 + at * .2) : this._drum(out, t + at, .1 + at * .25, 130);
      for (const [semitones, at, length] of call.notes) this._horn(out, t + at, base * Math.pow(2, semitones / 12), length, level);
      this.played++;
      return true;
    }

    // Battle reports from the engine: rout, rally, general, collapse, objective.
    event(type, ours) {
      // Reinforcements reaching the field sound like a rally: good news for one side, bad for the other.
      const name = {rout: 'rout', rally: 'rally', arrive: 'rally', general: 'general', collapse: 'collapse', objective: 'objective'}[type];
      return name ? this.cue(name + (ours ? 'Ours' : 'Enemy')) : false;
    }

    // How loud and where a point on the field sounds from the current camera.
    _hear(x, y, view) {
      if (!view) return {level: 1, pan: 0};
      const dx = (x - view.cx) / Math.max(1, view.halfW), dy = (y - view.cy) / Math.max(1, view.halfH), d = Math.hypot(dx, dy);
      const reach = d <= 1 ? 1 : 1 / (1 + (d - 1) * (d - 1) * 1.6);
      // A close camera hears what it looks at; a high one hears everything, further off.
      const height = clamp(.55 + .45 * Math.min(1, 320 / Math.max(1, view.halfW)), .55, 1);
      return {level: reach * height, pan: clamp(dx * .7, -1, 1)};
    }

    // One battlefield effect from the engine: arrow, musket, cannon or impact.
    effect(e, view, speed = 1, delay = 0) {
      if (!this.master) return false;
      const heard = this._hear(e.x, e.y, view), t = this.ctx.currentTime + delay;
      if (heard.level < .04) return false;
      const size = clamp(Math.sqrt((e.w || 60) / 90), .6, 1.5), level = heard.level * size;
      if (e.type === 'arrow') {
        if (!this._room('arrow', .14)) return false;
        this._arrows(this._out(heard.pan, .2), t, level * .45, 1.3 / speed);
      } else if (e.type === 'musket') {
        if (!this._room('musket', .1)) return false;
        this._muskets(this._out(heard.pan, .35), t, level * .7);
      } else if (e.type === 'cannon') {
        if (!this._room('cannon', .16)) return false;
        this._cannon(this._out(heard.pan, .6), t, level * .65, 1.2 / speed);
      } else if (e.type === 'impact') {
        if (!this._room(e.charge ? 'charge-hit' : 'clash', e.charge ? .2 : .07)) return false;
        this._clash(this._out(heard.pan, .12), t, level * .8, !!e.charge);
      } else return false;
      this.played++;
      return true;
    }

    // Called every frame with the visible state of the battle.
    update(state) {
      if (!this.master) return;
      const c = this.ctx, now = c.currentTime, view = state.view, speed = state.speed || 1;
      if (state.time < this.clock - .5) this.seen.clear();
      this.clock = state.time; this._prune(now);
      let melee = 0, hooves = 0, march = 0;
      if (state.active) {
        for (const e of state.effects || []) {
          if (this.seen.has(e.id)) continue;
          this.seen.add(e.id);
          // Only fresh effects sound, so a scrubbed replay does not fire a backlog at once.
          if (state.time - e.time < .6) this.effect(e, view, speed);
        }
        if (this.seen.size > 4000) this.seen.clear();
        for (const f of state.formations || []) {
          if (!(f.count > 0) || f.status === 'defeated' || f.fled) continue;
          const heard = this._hear(f.x, f.y, view).level, men = Math.sqrt(f.count / 400);
          if (f.engaged) melee += heard * men;
          else if (f.status === 'moving' || f.status === 'attacking' || f.status === 'routing') {
            if (f.type === 'cavalry') hooves += heard * men; else march += heard * men;
          }
        }
      }
      const settle = (gain, value) => gain.gain.setTargetAtTime(value, now, .25);
      settle(this.beds.wind, state.active ? .004 : .007);
      settle(this.beds.din, clamp(melee * .009, 0, .06));
      settle(this.beds.steel, clamp(melee * .003, 0, .02));
      settle(this.beds.rumble, clamp(hooves * .024, 0, .1));
      // Footfalls are scheduled a little ahead of the clock so they stay even at low frame rates.
      if (hooves > .05) {
        if (this.beat.hoof < now) this.beat.hoof = now;
        while (this.beat.hoof < now + .12 && this.ends.length < 110) {
          const out = this._out((this.random() - .5) * .5, 0), level = clamp(hooves * .04, .01, .09);
          this._noise(out, this.beat.hoof, {type: 'bandpass', freq: 240 + this.random() * 160, q: 2.2, decay: .05, peak: level});
          // Three quick beats and a gap: a gallop.
          this.beat.stride = (this.beat.stride + 1) % 4;
          this.beat.hoof += (this.beat.stride === 3 ? .19 : .085) / Math.min(2, Math.sqrt(speed)) * (.9 + this.random() * .2);
        }
      }
      if (march > .05) {
        if (this.beat.march < now) this.beat.march = now;
        while (this.beat.march < now + .12 && this.ends.length < 110) {
          this._noise(this._out(0, 0), this.beat.march, {type: 'lowpass', freq: 210, q: .8, decay: .09, peak: clamp(march * .012, .004, .035)});
          this.beat.march += .46 / Math.min(2, Math.sqrt(speed));
        }
      }
    }
  }

  BattleAudio.CALLS = CALLS;
  root.BattleAudio = BattleAudio;
  if (typeof module !== 'undefined' && module.exports) module.exports = BattleAudio;
})(typeof window !== 'undefined' ? window : globalThis);
