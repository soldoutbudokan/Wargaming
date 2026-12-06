/* Sound logic checks with a stand-in AudioContext: node test-audio.cjs.
   This verifies scheduling and state, not how anything sounds; test-ui.cjs renders real audio offline. */
const assert = require('node:assert/strict');
const BattleAudio = require('./audio.js');

const made = [];
const param = () => ({value: 0, events: [],
  setValueAtTime(v, t) { this.events.push(['set', v, t]); this.value = v; return this; },
  linearRampToValueAtTime(v, t) { this.events.push(['line', v, t]); return this; },
  exponentialRampToValueAtTime(v, t) { assert.ok(v > 0, 'exponential ramps need a positive target'); this.events.push(['exp', v, t]); return this; },
  setTargetAtTime(v, t) { this.events.push(['target', v, t]); this.value = v; return this; }});
const node = kind => {
  const n = {kind, connections: [], started: [], gain: param(), frequency: param(), Q: param(), pan: param(), playbackRate: param(),
    threshold: param(), knee: param(), ratio: param(), attack: param(), release: param(),
    connect(target) { assert.ok(target, `${kind} connects to something`); this.connections.push(target); return target; },
    start(t, offset) { assert.ok(t === undefined || Number.isFinite(t)); this.started.push(t ?? 0); }, stop(t) { assert.ok(Number.isFinite(t)); this.stopped = t; }};
  made.push(n); return n;
};
class FakeContext {
  constructor() { this.currentTime = 0; this.sampleRate = 8000; this.state = 'suspended'; this.destination = node('destination'); FakeContext.count++; }
  resume() { this.state = 'running'; }
  createGain() { return node('gain'); } createOscillator() { return node('osc'); } createBiquadFilter() { return node('filter'); }
  createBufferSource() { return node('source'); } createConvolver() { return node('convolver'); }
  createDynamicsCompressor() { return node('compressor'); } createStereoPanner() { return node('panner'); }
  createBuffer(channels, length) { const data = Array.from({length: channels}, () => new Float32Array(length)); return {getChannelData: i => data[i], length}; }
}
FakeContext.count = 0;
const count = kind => made.filter(n => n.kind === kind).length;
const view = {cx: 900, cy: 600, halfW: 900, halfH: 600};
const unit = (id, extra) => ({id, count: 500, x: 900, y: 600, status: 'holding', type: 'infantry', ...extra});

// Without Web Audio every call is a harmless no-op.
const silent = new BattleAudio({Context: null});
assert.equal(silent.available, false); assert.equal(silent.unlock(), false);
assert.equal(silent.cue('victory'), false); assert.equal(silent.event('rout', true), false);
silent.update({time: 1, active: true, effects: [{id: 1, type: 'cannon', time: 1, x: 0, y: 0}], formations: [unit(0)], view});
silent.setMuted(true); silent.setVolume(.4); silent.reset();

// Nothing is created until the player interacts.
let seed = 7; const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const audio = new BattleAudio({Context: FakeContext, random});
assert.equal(audio.available, true); assert.equal(audio.ready, false); assert.equal(FakeContext.count, 0);
assert.equal(audio.cue('charge'), false, 'No sound before unlock');
assert.equal(audio.unlock(), true); assert.equal(audio.ready, true); assert.equal(audio.ctx.state, 'running');
audio.unlock(); assert.equal(FakeContext.count, 1, 'One context however often it is unlocked');
assert.equal(count('source'), 4, 'Four continuous beds');
assert.ok(audio.noise.getChannelData(0).some(v => v !== 0), 'Noise buffer is filled');

// Each new effect sounds once.
const fire = (id, type, time, extra) => ({id, type, time, x: 900, y: 600, w: 120, ...extra});
let before = audio.played;
audio.update({time: 10, active: true, effects: [fire(1, 'cannon', 10)], formations: [], view});
assert.equal(audio.played, before + 1);
audio.update({time: 10.03, active: true, effects: [fire(1, 'cannon', 10)], formations: [], view});
assert.equal(audio.played, before + 1, 'An effect already heard is not repeated');
audio.ctx.currentTime = 1;
audio.update({time: 11, active: true, effects: [fire(2, 'arrow', 11), fire(3, 'musket', 11), fire(4, 'impact', 11, {charge: 1})], formations: [], view});
assert.equal(audio.played, before + 4, 'Arrows, muskets and a charge each sound');
audio.update({time: 12, active: true, effects: [fire(5, 'musket', 9)], formations: [], view});
assert.equal(audio.played, before + 4, 'A stale effect stays silent');
audio.update({time: 12.5, active: true, effects: [fire(6, 'cannon', 12.5, {x: 9000, y: 9000})], formations: [], view});
assert.equal(audio.played, before + 4, 'Fire far outside the view is not heard');
audio.ctx.currentTime = 2;
audio.update({time: 12.6, active: false, effects: [fire(7, 'cannon', 12.6)], formations: [], view});
assert.equal(audio.played, before + 4, 'A paused battle is quiet');

// Rewinding the clock lets a replay sound again.
audio.update({time: 10, active: true, effects: [fire(1, 'cannon', 10)], formations: [], view});
assert.equal(audio.played, before + 5);

// Beds follow the fighting.
audio.update({time: 13, active: true, effects: [], view, formations: [unit(0, {engaged: true}), unit(1, {type: 'cavalry', status: 'moving'}), unit(2, {status: 'moving'})]});
assert.ok(audio.beds.din.gain.value > 0 && audio.beds.rumble.gain.value > 0);
assert.ok(audio.beat.hoof > 2 && audio.beat.march > 2, 'Hooves and marching feet are scheduled ahead');
audio.update({time: 13.1, active: false, effects: [], view, formations: [unit(0, {engaged: true})]});
assert.equal(audio.beds.din.gain.value, 0, 'The din fades when the battle pauses');

// Calls, rate limits, style and mute.
audio.ctx.currentTime = 5;
assert.equal(audio.event('rout', false), true); assert.equal(audio.event('rout', false), false, 'The same call is not stacked');
audio.ctx.currentTime = 7;
assert.equal(audio.event('rout', true), true); assert.equal(audio.event('nonsense', true), false);
for (const name of Object.keys(BattleAudio.CALLS)) { audio.ctx.currentTime += 2; assert.equal(audio.cue(name), true, name); }
audio.setStyle('bugle'); audio.ctx.currentTime += 2; assert.equal(audio.cue('victory'), true);
audio.setStyle('anything'); assert.equal(audio.style, 'horn');
audio.setMuted(true); assert.equal(audio.master.gain.value, 0);
audio.setMuted(false); audio.setVolume(.5); assert.equal(audio.master.gain.value, .5);
audio.setVolume(4); assert.equal(audio.volume, 1);

// A flood of effects is capped rather than stacked without limit.
audio.ctx.currentTime = 60; before = audio.played;
for (let i = 0; i < 400; i++) audio.effect(fire(100 + i, 'musket', 0), view);
assert.equal(audio.played, before + 1, 'Volleys in the same instant collapse to one');
for (const n of made) for (const key of ['gain', 'frequency']) for (const e of n[key].events) assert.ok(Number.isFinite(e[1]) && Number.isFinite(e[2]), 'Scheduled values are finite');

console.log('Audio checks passed: silent fallback, unlock on demand, one sound per effect, stale/off-screen/paused silence, replay rewind, beds, calls, mute and limits.');
