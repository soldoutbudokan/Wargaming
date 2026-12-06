/* DOM integration: npm install --no-save jsdom; node test-app.cjs.
   Executes app + terrain + simulation with a mock renderer. This is not browser/graphics verification. */
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { JSDOM, VirtualConsole } = require('jsdom');

const root = __dirname;
const errors = [];
const checks = [];
const virtualConsole = new VirtualConsole();
virtualConsole.on('jsdomError', error => errors.push(error.message));
const dom = new JSDOM(fs.readFileSync(path.join(root, 'index.html'), 'utf8'), {
  url: 'https://field-command.test/', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole
});
const { window } = dom;
const document = window.document;
window.addEventListener('error', event => errors.push(event.error?.stack || event.message));
window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
window.HTMLElement.prototype.setPointerCapture = function (id) { this._pointerCapture = id; };
window.HTMLElement.prototype.hasPointerCapture = function (id) { return this._pointerCapture === id; };
window.HTMLElement.prototype.releasePointerCapture = function () { this._pointerCapture = null; };
let raf = [], now = 0;
window.requestAnimationFrame = callback => { raf.push(callback); return raf.length; };
window.cancelAnimationFrame = () => {};
const map = document.getElementById('map-container');
let bounds = { left: 274, top: 124, width: 1040, height: 580 };
map.getBoundingClientRect = () => ({ ...bounds, x: bounds.left, y: bounds.top,
  right: bounds.left + bounds.width, bottom: bounds.top + bounds.height, toJSON() { return this; } });

// The real app and simulation execute unchanged; only canvas rendering/layout is substituted.
window.BattleRenderer = class MockRenderer {
  constructor(container) {
    this.container = container; this.view = { cx: 900, cy: 600, zoom: 1 };
    this.stats = { renderer: 'Canvas', drawnSoldiers: 0 }; this.frames = []; this.resize();
  }
  resize() { this.width = bounds.width; this.height = bounds.height; this.fitScale = Math.min(this.width / 1800, this.height / 1200); }
  get scale() { return this.fitScale * this.view.zoom; }
  setScenario(scenario) { this.scenario = scenario; }
  setFormations(formations) { this.formations = formations; }
  resetView() { this.view = { cx: 900, cy: 600, zoom: 1 }; }
  worldToScreen(x, y) { return { x: (x - this.view.cx) * this.scale + this.width / 2, y: (y - this.view.cy) * this.scale + this.height / 2 }; }
  screenToWorld(x, y) { return { x: (x - bounds.left - this.width / 2) / this.scale + this.view.cx, y: (y - bounds.top - this.height / 2) / this.scale + this.view.cy }; }
  pan(dx, dy) { this.view.cx -= dx / this.scale; this.view.cy -= dy / this.scale; }
  zoomAt(x, y, factor) { const before = this.screenToWorld(x, y); this.view.zoom = Math.max(.65, Math.min(5, this.view.zoom * factor)); const after = this.screenToWorld(x, y); this.view.cx += before.x - after.x; this.view.cy += before.y - after.y; }
  render(formations, selected, opts) { this.last = { formations, selected, opts }; this.stats.drawnSoldiers = formations.reduce((n, f) => n + f.count, 0); }
};

let BATTLES_COUNT = 0;
const $ = id => { const node = document.getElementById(id); assert.ok(node, `DOM element #${id} exists`); return node; };
const click = id => $(id).click();
const set = (id, value, type = 'change') => { const node = $(id); node.value = value; node.dispatchEvent(new window.Event(type, { bubbles: true })); };
const key = (value, code = value) => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: value, code, bubbles: true, cancelable: true }));
function tick(seconds = .2) {
  for (let i = 0; i < Math.ceil(seconds * 60); i++) {
    const callbacks = raf; raf = []; now += 1000 / 60;
    for (const callback of callbacks) callback(now);
  }
  assert.deepEqual(errors, [], 'No application runtime errors');
}
function pointEvent(type, x, y, extra = {}) {
  const event = new window.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, ...extra });
  Object.defineProperty(event, 'pointerId', { value: 1 });
  Object.defineProperty(event, 'pointerType', { value: extra.pointerType || 'mouse' });
  map.dispatchEvent(event);
}
function tapWorld(x, y, extra = {}) {
  const point = window.fieldCommand.renderer.worldToScreen(x, y);
  pointEvent('pointerdown', bounds.left + point.x, bounds.top + point.y, extra);
  pointEvent('pointerup', bounds.left + point.x, bounds.top + point.y, extra);
}
function scenario(index) { click('scenario-picker'); const choice = document.querySelectorAll('.scenario-option')[index]; assert.ok(choice); choice.click(); tick(.15); }
function check(name, callback) { callback(); checks.push(name); }

try {
  for (const script of document.querySelectorAll('script[src]')) {
    const source = script.getAttribute('src');
    if (source === 'renderer.js') continue;
    window.eval(fs.readFileSync(path.join(root, source), 'utf8') + `\n//# sourceURL=${source}`);
  }
  BATTLES_COUNT = window.BATTLES.length;
  tick(.2);
  const api = () => window.fieldCommand;
  assert.ok(api(), 'App initialized');
  check('Initial DOM and engine load', () => {
    assert.equal(api().engine.scenarioId, 'cannae');
    assert.equal(api().engine.formations.length, 24);
    assert.equal(api().engine.formations.reduce((n, f) => n + f.count, 0), 10000);
    assert.equal(document.querySelectorAll('.unit-card').length, 12);
    assert.equal($('battle-name').textContent, 'Cannae');
    // A first visit is offered the guided battle in place of the usual hint.
    assert.equal(api().coach.offer, true); assert.equal($('coach').hidden, false); assert.equal($('map-hint').hidden, true);
    assert.equal($('coach-actions').hidden, false); assert.equal(api().renderer.last ? api().renderer.last.opts.marks : null, null);
    click('coach-later'); assert.equal(api().coach, null); assert.equal($('coach').hidden, true); assert.equal($('map-hint').hidden, false);
  });
  check('100,000-soldier engine and roster reset', () => {
    set('army-size', '100000'); tick(.2);
    assert.equal(api().engine.formations.reduce((n, f) => n + f.count, 0), 100000);
    assert.equal(api().recordingLength, 1); assert.equal(api().running, false);
  });
  check('Selection, hold, charge, and formation controls', () => {
    document.querySelector('.unit-card').click();
    assert.equal(api().selected.join(','), '0');
    assert.equal($('condition-panel').hidden, false);
    const unit = api().engine.formations[0];
    const restore = { morale: unit.morale, cohesion: unit.cohesion, fatigue: unit.fatigue };
    unit.morale = 73; unit.cohesion = 61; unit.fatigue = 68; tick(.2);
    assert.equal($('condition-morale').textContent, '73%');
    assert.equal($('condition-cohesion').textContent, '61%');
    assert.equal($('condition-fatigue').textContent, '68%');
    assert.match($('condition-advice').textContent, /Tired/);
    Object.assign(unit, restore); tick(.2);
    click('inspect-selection'); assert.equal(api().renderer.view.cx, unit.x); assert.ok(api().renderer.view.zoom >= 5);
    click('reset-view');
    click('charge-order'); assert.equal(api().engine.formations[0].command, 'charge');
    click('hold-order'); assert.equal(api().engine.formations[0].command, 'hold');
    const formation = $('formation-select');
    const option = [...formation.options].find(o => o.value === 'column');
    if (option) { set('formation-select', 'column'); assert.equal(api().engine.formations[0].stance, 'column'); }
    click('select-all'); assert.equal(api().selected.length, 12);
    key('Escape', 'Escape'); assert.equal(api().selected.length, 0); assert.equal($('condition-panel').hidden, true);
  });
  check('Map selection and paused move order', () => {
    const unit = api().engine.formations[0]; tapWorld(unit.x, unit.y);
    assert.equal(api().selected.join(','), '0');
    if (api().engine.terrain) {
      const previous = { command: unit.command, x: unit.targetX, y: unit.targetY };
      assert.equal(api().engine.terrain.sample(190, 180).blocked, true);
      tapWorld(190, 180);
      assert.equal(unit.command, previous.command); assert.equal(unit.targetX, previous.x); assert.equal(unit.targetY, previous.y);
      assert.match($('toast').textContent, /Deep water/);
    }
    tapWorld(300, 650); assert.equal(unit.command, 'move');
    assert.equal(api().running, false);
  });
  check('Simulation advances, pauses, and records', () => {
    const unit = api().engine.formations[0], previousY = unit.y;
    click('play-button'); tick(3.2); assert.ok(api().engine.time > 3);
    assert.notEqual(unit.y, previousY); assert.ok(api().recordingLength >= 3);
    if (!process.argv.includes('--initial')) {
      assert.ok(unit.fatigue > 0, 'Actual movement increases fatigue');
      assert.equal($('condition-fatigue').textContent, Math.round(unit.fatigue) + '%');
      assert.equal($('condition-terrain').textContent, unit.terrain);
    }
    click('play-button'); const time = api().engine.time; tick(.25); assert.equal(api().engine.time, time);
  });
  check('Replay forward, scrub, restart, and paused return', () => {
    const time = api().engine.time;
    click('replay-button'); assert.equal(api().replayMode, true); tick(.6); assert.ok(api().replayCursor > 1);
    assert.ok(Math.abs(api().renderer.last.opts.time - .6) < .06, 'Replay advances by recorded seconds rather than one index per second');
    assert.equal($('replay-tray').hidden, false); assert.equal($('charge-order').disabled, true);
    set('replay-scrub', $('replay-scrub').max, 'input'); assert.equal(api().replayCursor, api().recordingLength - 1);
    click('play-button'); tick(.2); assert.ok(api().replayCursor < api().recordingLength - 1);
    click('replay-play'); const cursor = api().replayCursor; tick(.2); assert.equal(api().replayCursor, cursor);
    set('replay-scrub', 0, 'input'); tick(.1); assert.equal(api().replayCursor, 0);
    click('exit-replay'); assert.equal(api().replayMode, false); assert.equal(api().engine.time, time);
    assert.equal(api().running, false); assert.equal($('replay-tray').hidden, true);
  });
  check('Replay return preserves a running battle', () => {
    click('play-button'); tick(.2); click('replay-button'); tick(.2); click('exit-replay');
    assert.equal(api().running, true); const time = api().engine.time; tick(.2); assert.ok(api().engine.time > time);
    click('play-button');
  });
  check('Scenario switch, period roster, notes, and recording reset', () => {
    scenario(1); assert.equal(api().engine.scenarioId, 'hastings'); assert.equal(api().recordingLength, 1);
    assert.equal(api().running, false); assert.equal(api().selected.length, 0);
    scenario(2); assert.equal(api().engine.scenarioId, 'austerlitz');
    if (!process.argv.includes('--initial')) {
      assert.ok(api().engine.formations.some(f => /artillery|cannon|battery/.test(f.type + ' ' + f.name.toLowerCase())));
      assert.ok(!api().engine.formations.some(f => f.type === 'archers'));
      const ranged = api().engine.formations.find(f => f.team === 0 && f.maxAmmo > 0);
      assert.ok(ranged, 'Period weapon has ammunition');
      document.querySelector(`.unit-card[data-id="${ranged.id}"]`).click(); tick(.2);
      assert.match($('condition-ammo').textContent, /volleys/);
      const restore = { ammo: ranged.ammo, reload: ranged.reload };
      ranged.ammo = 2; ranged.reload = 3.4; tick(.2);
      assert.equal($('condition-ammo').textContent, '2 volleys left');
      assert.equal($('condition-reload').textContent, 'Reloading · 3.4s');
      ranged.ammo = 0; ranged.reload = 0; tick(.2);
      assert.equal($('condition-reload').textContent, 'Out of ammunition');
      Object.assign(ranged, restore); tick(.2);
      assert.ok(!/NaN|undefined/.test($('condition-panel').textContent));
      assert.ok(api().engine.terrain, 'Engine has shared terrain');
    }
    click('history-button'); assert.ok($('notes-context').textContent.trim());
    document.querySelector('#history-dialog .dialog-close').click();
  });
  check('Small-screen flag pointer coordinates', () => {
    scenario(0); set('army-size', '10000'); bounds = { left: 0, top: 110, width: 390, height: 250 };
    api().renderer.resize(); const f = api().engine.formations[2], ren = api().renderer;
    const p = ren.worldToScreen(f.x, f.y), a = f.angle + Math.PI / 2;
    const y = bounds.top + p.y - Math.max(14, (Math.abs(Math.sin(a)) * f.width + Math.abs(Math.cos(a)) * f.depth) * ren.scale / 2 + 7);
    pointEvent('pointerdown', bounds.left + p.x, y); pointEvent('pointerup', bounds.left + p.x, y);
    assert.equal(api().selected.join(','), '2');
  });
  check('Zoom, pan, keyboard selection, and reset', () => {
    const ren = api().renderer, zoom = ren.view.zoom; click('zoom-in'); assert.ok(ren.view.zoom > zoom);
    const x = ren.view.cx; key('ArrowRight', 'ArrowRight'); assert.ok(ren.view.cx > x);
    click('reset-view'); assert.equal(ren.view.zoom, 1); assert.equal(ren.view.cx, 900);
    key('a', 'KeyA'); assert.equal(api().selected.length, 12); key('h', 'KeyH');
    assert.ok(api().engine.formations.filter(f => f.team === 0).every(f => f.command === 'hold'));
  });
  check('Right-click orders, queue, facing drag, groups, and same-arm select', () => {
    bounds = { left: 274, top: 124, width: 1040, height: 580 }; api().renderer.resize();
    scenario(0); const eng = api().engine, ren = api().renderer, f = eng.formations[0];
    const screen = (x, y) => { const p = ren.worldToScreen(x, y); return [bounds.left + p.x, bounds.top + p.y]; };
    tapWorld(f.x, f.y); assert.equal(api().selected.join(','), '0');
    tapWorld(f.x - 60, f.y - 150, { button: 2 });
    assert.equal(f.command, 'move'); assert.equal(f._orders.length, 0);
    tapWorld(f.x + 80, f.y - 260, { button: 2, shiftKey: true });
    assert.equal(f._orders.length, 1, 'Shift queues a second order');
    const [sx, sy] = screen(400, 700);
    pointEvent('pointerdown', sx, sy, { button: 2 }); pointEvent('pointermove', sx + 60, sy, { button: 2 }); tick(.05);
    assert.ok(ren.last.opts.facingPreview, 'Dragging shows where the line will face');
    pointEvent('pointerup', sx + 60, sy, { button: 2 });
    assert.ok(Math.abs(f._faceAngle) < .05, 'Formation will face along the drag');
    assert.equal(f._orders.length, 0, 'A plain order replaces the queue');
    const foe = eng.formations[14]; tapWorld(foe.x, foe.y, { button: 2 });
    assert.equal(f.command, 'attack'); assert.ok(f.targetId >= 12, 'Right-clicking an enemy attacks it');
    const struck = eng.formations[f.targetId];
    const peer = eng.formations[1]; tapWorld(peer.x, peer.y); tapWorld(peer.x, peer.y);
    const arm = eng.formations.filter(v => v.team === 0 && v.type === peer.type).map(v => v.id);
    assert.equal([...api().selected].sort((a, b) => a - b).join(','), arm.join(','), 'Double-click takes every formation of that arm');
    const chord = (code, extra) => document.dispatchEvent(new window.KeyboardEvent('keydown', { key: code.slice(-1), code, bubbles: true, cancelable: true, ...extra }));
    chord('Digit1', { ctrlKey: true }); key('Escape', 'Escape'); assert.equal(api().selected.length, 0);
    chord('Digit1'); assert.equal([...api().selected].sort((a, b) => a - b).join(','), arm.join(','), 'Number key recalls the group');
    const [hx, hy] = screen(foe.x, foe.y); pointEvent('pointermove', hx, hy); tick(.05);
    assert.equal(api().hoverId, struck.id); assert.equal($('hover-tip').hidden, false);
    assert.ok($('hover-tip').textContent.includes(struck.name));
  });
  check('Commanding the other army', () => {
    scenario(0); assert.equal($('side').options.length, 2); assert.equal($('side').options[1].textContent, 'Rome');
    set('side', '1'); tick(.2);
    const eng = api().engine;
    assert.equal(api().side, 1); assert.equal(eng.side, 1);
    assert.equal($('friendly-label').textContent, 'ROME'); assert.equal($('enemy-label').textContent, 'CARTHAGE');
    assert.equal($('army-name').textContent, 'Rome'); assert.ok($('commander').textContent.includes('Varro'));
    assert.ok($('briefing').textContent.includes('Hannibal has the horsemen'));
    assert.equal(document.querySelectorAll('.unit-card').length, 12);
    assert.ok([...document.querySelectorAll('.unit-name')].some(n => n.textContent === 'First legion'));
    assert.equal(api().renderer.scenario.side, 1);
    const legion = eng.formations[1]; tapWorld(legion.x, legion.y); assert.equal(api().selected.join(','), '1');
    tapWorld(legion.x, legion.y + 120, { button: 2 }); assert.equal(legion.command, 'move');
    const foe = eng.formations[14]; tapWorld(foe.x, foe.y, { button: 2 });
    assert.equal(legion.command, 'attack'); assert.ok(eng.formations[legion.targetId].team === 1);
    click('history-button'); assert.ok($('notes-tactic').textContent.includes('Roman plan'));
    document.querySelector('#history-dialog .dialog-close').click();
    // The scenario dialog offers both armies; the choice carries over until changed.
    click('scenario-picker'); const offers = document.querySelectorAll('.scenario-side'); assert.equal(offers.length, BATTLES_COUNT);
    offers[1].click(); tick(.15);
    assert.equal(api().engine.scenarioId, 'hastings'); assert.equal(api().side, 1); assert.equal($('friendly-label').textContent, 'ENGLISH');
    assert.equal(api().engine.objective.holder, 0, 'The English hold the ridge');
    click('scenario-picker'); document.querySelectorAll('.scenario-option')[0].click(); tick(.15);
    assert.equal(api().side, 0); assert.equal($('friendly-label').textContent, 'CARTHAGE');
  });
  check('Deployment: drag to place, right-drag to turn, zone and overlap refusals', () => {
    scenario(0); tick(.05);
    const eng = api().engine, ren = api().renderer, zone = eng.deployment;
    const screen = (x, y) => { const p = ren.worldToScreen(x, y); return [bounds.left + p.x, bounds.top + p.y]; };
    const drag = (from, to, extra = {}, during) => {
      const [ax, ay] = screen(...from), [bx, by] = screen(...to);
      pointEvent('pointerdown', ax, ay, extra); pointEvent('pointermove', (ax + bx) / 2, (ay + by) / 2, extra); pointEvent('pointermove', bx, by, extra); tick(.05);
      if (during) during(); pointEvent('pointerup', bx, by, extra); tick(.05);
    };
    assert.equal($('phase-label').textContent, 'Deployment'); assert.ok(eng.deploying);
    assert.deepEqual({...ren.last.opts.deployment}, {...zone}, 'The zone is drawn before the battle');
    const f = eng.formations.find(v => v.team === 0 && v.type === 'cavalry');
    let spot = null;
    for (let y = zone.y1 - 40; !spot && y > zone.y0; y -= 25) for (let x = zone.x0 + 90; !spot && x < zone.x1 - 90; x += 40) if (!eng.deployProblem([{id: f.id, x, y}])) spot = [x, y];
    assert.ok(spot);
    drag([f.x, f.y], spot, {}, () => {
      const preview = ren.last.opts.deployPreview;
      assert.ok(preview && preview.items.length === 1 && preview.problem === '', 'A ghost shows where the formation will stand');
      assert.ok(map.classList.contains('placing'));
    });
    assert.ok(Math.abs(f.x - spot[0]) < .5 && Math.abs(f.y - spot[1]) < .5, 'The formation is placed where it was dropped');
    assert.equal(api().selected.join(','), String(f.id)); assert.equal(f.command, 'hold');
    assert.equal(api().recordingLength, 1, 'The replay starts from the new deployment');
    assert.equal(ren.last.opts.deployPreview, null); assert.ok(!map.classList.contains('placing'));
    assert.ok($('toast').textContent.includes('placed'));
    // Refusals leave the formation where it was and say why.
    const [px, py] = [f.x, f.y];
    drag([f.x, f.y], [f.x, zone.y0 - 120], {}, () => assert.equal(ren.last.opts.deployPreview.problem, 'zone'));
    assert.equal(f.x, px); assert.equal(f.y, py); assert.ok($('toast').textContent.includes('zone'));
    const other = eng.formations.find(v => v.team === 0 && v.id !== f.id && v.type === 'infantry');
    drag([f.x, f.y], [other.x, other.y], {}, () => assert.equal(ren.last.opts.deployPreview.problem, 'overlap'));
    assert.equal(f.x, px); assert.ok($('toast').textContent.includes('same ground'));
    // The right button turns a formation where it stands.
    drag([f.x, f.y], [f.x + 140, f.y], { button: 2 }, () => assert.equal(ren.last.opts.deployPreview.items[0].x, f.x));
    assert.ok(Math.abs(f.angle) < .02, 'The formation faces along the drag'); assert.equal(f.x, px);
    // A group moves together and keeps its shape.
    key('a', 'KeyA'); const mine = eng.formations.filter(v => v.team === 0), was = mine.map(v => [v.x, v.y]);
    drag([other.x, other.y], [other.x + 25, other.y + 30]);
    mine.forEach((v, i) => assert.ok(Math.abs(v.x - was[i][0] - 25) < .5 && Math.abs(v.y - was[i][1] - 30) < .5, `${v.name} moved with the group`));
    assert.equal(api().selected.length, 12);
    // Plain clicks behave as before: select a formation, order it across the field.
    key('Escape', 'Escape'); tapWorld(other.x, other.y); assert.equal(api().selected.join(','), String(other.id));
    tapWorld(other.x, other.y - 200, { button: 2 }); assert.equal(other.command, 'move');
    // Touch: dragging an unselected formation pans; dragging a selected one places it.
    const before = ren.view.cx, start = [f.x, f.y];
    drag([f.x, f.y], [f.x + 60, f.y], { pointerType: 'touch' });
    assert.notEqual(ren.view.cx, before, 'A touch drag over an unselected formation pans'); assert.equal(f.x, start[0]);
    click('reset-view'); tapWorld(f.x, f.y, { pointerType: 'touch' }); assert.equal(api().selected.join(','), String(f.id));
    drag([f.x, f.y], [f.x, f.y - 40], { pointerType: 'touch' });
    assert.ok(Math.abs(f.y - start[1] + 40) < .5, 'A touch drag on the selected formation places it');
    // A click that wobbles a few pixels selects; it does not redeploy.
    const [wx, wy] = screen(other.x, other.y), stood = [other.x, other.y];
    pointEvent('pointerdown', wx, wy); pointEvent('pointermove', wx + 7, wy + 3); pointEvent('pointerup', wx + 7, wy + 3); tick(.05);
    assert.equal(other.x, stood[0]); assert.equal(other.y, stood[1]); assert.equal(api().selected.join(','), String(other.id));
    // Once the battle begins the zone goes and drags select again.
    click('play-button'); tick(.2); click('play-button');
    assert.ok(!eng.deploying); assert.equal(ren.last.opts.deployment, null);
    const held = [f.x, f.y];
    drag([f.x, f.y], [f.x + 80, f.y - 60], {}, () => { assert.equal(ren.last.opts.deployPreview, null); assert.ok(ren.last.opts.selectionRect); });
    assert.ok(Math.hypot(f.x - held[0], f.y - held[1]) < 5, 'Formations cannot be dragged after the battle starts');
  });
  check('Guided first battle: every step, auto-pause, and a win', () => {
    click('help-button'); click('guide-coach'); tick(.1);
    const eng = api().engine, ren = api().renderer, f = id => eng.formations[id];
    const step = () => api().coach.step, marks = () => [...ren.last.opts.marks].sort((a, b) => a - b).join(',');
    const order = (id, target) => { tapWorld(f(id).x, f(id).y); tapWorld(f(target).x, f(target).y, { button: 2 }); tick(.05); };
    const until = (test, seconds) => { for (let i = 0; i < seconds * 4 && !test(); i++) tick(.25); assert.ok(test(), 'The guide moves on'); };
    assert.equal($('guide-dialog').open, false); assert.equal(eng.scenarioId, 'cannae'); assert.equal(eng.difficulty, 'drill'); assert.equal(api().side, 0);
    assert.equal(step(), 0); assert.ok(map.classList.contains('guided')); assert.equal($('coach-actions').hidden, true);
    assert.equal($('coach-step').textContent, `GUIDED BATTLE · 1 OF ${api().coach.steps}`); assert.equal(marks(), '6');
    click('play-button'); assert.equal(api().running, false, 'The battle cannot start mid-setup'); assert.ok($('toast').textContent.includes('Finish this step'));
    tapWorld(f(6).x, f(6).y); tick(.05); assert.equal(step(), 1); assert.equal(marks(), '12');
    tapWorld(f(12).x, f(12).y, { button: 2 }); tick(.05); assert.equal(step(), 2); assert.equal($('coach-note').textContent, '1 of 4 sent');
    assert.equal(marks(), '0,5,11,12,17');
    order(0, 12); order(5, 17); assert.equal($('coach-note').textContent, '3 of 4 sent'); order(11, 17);
    assert.equal(step(), 3); assert.equal(marks(), '2,3'); assert.ok($('formation-select').classList.contains('coach-target'));
    tapWorld(f(2).x, f(2).y); tapWorld(f(3).x, f(3).y, { shiftKey: true }); set('formation-select', 'shieldwall'); tick(.05);
    assert.equal(step(), 4); assert.ok($('play-button').classList.contains('coach-target')); assert.ok(!$('formation-select').classList.contains('coach-target'));
    document.querySelector('[data-speed="4"]').click(); click('play-button'); tick(.2);
    assert.equal(step(), 5); assert.ok(api().running);
    until(() => step() >= 6, 40);
    assert.equal(step(), 6); assert.equal(api().running, false, 'The guide pauses for the decision'); assert.equal(api().coach.held, true);
    key('Escape', 'Escape'); [1, 4, 9, 8].forEach((id, i) => tapWorld(f(id).x, f(id).y, { shiftKey: i > 0 })); key('c', 'KeyC'); tick(.1);
    assert.ok(step() >= 7); assert.ok(api().running, 'and resumes once the order is given');
    until(() => step() >= 8, 60);
    assert.equal(api().running, false);
    const rider = eng.formations.find(v => v.team === 0 && v.type === 'cavalry' && v.count > 0 && !['routing', 'defeated'].includes(v.status));
    const rear = eng.formations.filter(v => v.team === 1 && v.type === 'infantry' && v.count > 0 && !['routing', 'defeated'].includes(v.status)).sort((a, b) => a.y - b.y)[0];
    assert.ok(ren.last.opts.marks.includes(rear.id), 'The rear rank is marked');
    key('Escape', 'Escape'); tapWorld(rider.x, rider.y); tapWorld(rider.x, rider.y); tapWorld(rear.x, rear.y, { button: 2 }); tick(.1);
    assert.equal(step(), 9); assert.ok(api().running);
    until(() => !!eng.winner, 150);
    tick(.2);
    assert.equal(eng.winner, 'friendly', 'Following the guide wins the battle');
    assert.equal(api().coach.over, true); assert.equal($('coach-title').textContent, 'That is the whole game'); assert.equal(ren.last.opts.marks, null);
    click('coach-skip'); assert.equal(api().coach, null); assert.equal($('coach').hidden, true); assert.ok(!map.classList.contains('guided'));
    // Restart keeps the guide; any other battle ends it.
    click('help-button'); click('guide-coach'); tick(.1); tapWorld(api().engine.formations[6].x, api().engine.formations[6].y); tick(.05); assert.equal(step(), 1);
    click('restart'); tick(.1); assert.equal(step(), 0); assert.equal(api().engine.difficulty, 'drill');
    scenario(1); assert.equal(api().coach, null); assert.equal($('coach').hidden, true); assert.notEqual(api().engine.difficulty, 'drill');
    document.querySelector('[data-speed="1"]').click();
  });
  check('Six battles: reinforcements on a timetable, stakes, and dusk', () => {
    assert.equal(BATTLES_COUNT, 6);
    click('scenario-picker'); assert.equal(document.querySelectorAll('.scenario-option').length, 6);
    assert.ok($('scenario-dialog').textContent.includes('Six turning points'));
    // Waterloo as the Allies: three Prussian formations are still on the march.
    document.querySelectorAll('.scenario-side')[5].click(); tick(.15);
    let eng = api().engine; assert.equal(eng.scenarioId, 'waterloo'); assert.equal(api().side, 1); assert.equal($('friendly-label').textContent, 'ALLIES');
    const late = eng.formations.filter(f => f.team === 0 && f.away); assert.equal(late.length, 3);
    const card = id => document.querySelector(`.unit-card[data-id="${id}"]`);
    for (const f of late) {
      assert.ok(card(f.id).classList.contains('away'));
      assert.equal(card(f.id).querySelector('.unit-status').textContent, `Arrives ${f.arrives === 150 ? '02:30' : '03:35'}`);
    }
    card(late[0].id).click(); assert.equal(api().selected.length, 0); assert.ok($('toast').textContent.includes('reaches the field at'));
    click('select-all'); assert.equal(api().selected.length, 9, 'Only formations on the field can be selected');
    assert.ok(late.every(f => !api().selected.includes(f.id)));
    const strength = Number($('friendly-count').textContent.replace(/\D/g, ''));
    assert.equal(strength, eng.formations.filter(f => f.team === 0).reduce((n, f) => n + f.count, 0), 'The army total counts the corps still marching');
    document.querySelector('[data-speed="4"]').click(); click('play-button');
    for (let i = 0; i < 400 && eng.time < 152 && !eng.winner; i++) tick(1);
    assert.ok(eng.time >= 152 || eng.winner, 'The battle runs past the first arrival');
    if (!eng.winner) {
      const here = late.filter(f => f.arrives === 150);
      assert.ok(here.every(f => !f.away && !card(f.id).classList.contains('away')));
      assert.ok(here.every(f => !/Arrives/.test(card(f.id).querySelector('.unit-status').textContent)));
      assert.ok($('event-feed').textContent.includes('has reached the field'), 'Arrivals are reported');
      click('play-button'); card(here[0].id).click(); assert.equal(api().selected.join(','), String(here[0].id));
      assert.ok(card(late.find(f => f.arrives === 215).id).classList.contains('away'));
    } else click('result-reset');
    document.querySelector('[data-speed="1"]').click();
    // Agincourt: archers behind stakes, and advice that says when they have left them.
    scenario(4); eng = api().engine; assert.equal(eng.scenarioId, 'agincourt'); assert.equal(api().side, 0);
    const bow = eng.formations.find(f => f.stakes); assert.ok(bow.staked);
    card(bow.id).click(); tick(.1); assert.ok($('condition-advice').textContent.includes('Planted stakes'));
    eng.order([bow.id], bow.x, bow.y - 90); click('play-button');
    for (let i = 0; i < 60 && bow.staked; i++) tick(1);
    click('play-button'); tick(.2);
    assert.equal(bow.staked, false); assert.ok($('condition-advice').textContent.includes('left their stakes'));
    // Dusk at Agincourt: the French had to break the line and did not.
    click('restart'); tick(.15); eng = api().engine; eng._ai = () => {}; eng.time = eng.timeLimit - 2;
    click('play-button'); for (let i = 0; i < 20 && !eng.winner; i++) tick(1); tick(.3);
    assert.equal(eng.winner, 'friendly'); assert.equal(eng.resultReason, 'time_limit');
    assert.ok($('result-description').textContent.includes('The day ended with your line unbroken'));
    click('result-reset');
  });
  check('Battle reports and after-action card', () => {
    scenario(0); const eng = api().engine; eng.charge(eng.formations.filter(f => f.team === 0).map(f => f.id));
    click('play-button');
    for (let i = 0; i < 260 && !eng.winner; i++) tick(1);
    assert.ok(eng.winner, 'A charged battle reaches a result');
    tick(.2);
    assert.equal($('result-card').hidden, false);
    assert.ok($('event-feed').children.length > 0, 'Routs are reported in the feed');
    assert.equal($('result-stats').children.length, 4);
    assert.equal($('result-chart').querySelectorAll('path').length, 2, 'One line per army');
    assert.ok(!/NaN|undefined/.test($('result-card').textContent + $('result-chart').innerHTML));
    click('result-next'); assert.equal(eng === api().engine, false); assert.equal(api().engine.scenarioId, 'hastings');
    assert.equal($('result-card').hidden, true);
  });
  console.log(JSON.stringify({ passed: true, method: 'JSDOM DOM/app/engine integration with a mocked renderer and controlled animation clock; not browser or graphics verification', checks, errors }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ passed: false, completedChecks: checks, message: error.message, stack: error.stack, errors }, null, 2));
  process.exitCode = 1;
} finally { dom.window.close(); }
