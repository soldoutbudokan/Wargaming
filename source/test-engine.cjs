'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const context = {window: {}};
vm.createContext(context);
for (const file of ['terrain.js', 'engine.js']) vm.runInContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), context);
const BattleEngine = context.window.BattleEngine;
const STEP = 1 / 30;
const ids = Array.from({length: 12}, (_, i) => i);
const BATTLES = [['cannae', 0.4], ['hastings', 0.5], ['austerlitz', 0.48], ['gaugamela', 0.44], ['agincourt', 0.38], ['waterloo', 0.46]];

function advance(engine, seconds) {
  for (let i = 0; i < Math.ceil(seconds / STEP); i++) engine.update(STEP);
}

function flatTerrain(sample = () => ({})) {
  return {
    sample(x, y) { return {type: 'plain', name: 'Open ground', blocked: false, speed: 1, cover: 0, elevation: 0, ...sample(x, y)}; },
    findPath(sx, sy, tx, ty) { return [{x: tx, y: ty}]; },
    lineOfSight() { return true; }
  };
}

// Two isolated formations let the tests distinguish a mechanic from unrelated AI changes.
function pair(friendlyId = 1, enemyId = 13, terrain = flatTerrain()) {
  const engine = new BattleEngine({id: 'austerlitz', seed: 42}, 100000);
  engine._ai = () => {};
  engine.fog = null;
  engine.objective = null;
  engine.terrain = terrain;
  engine.formations.forEach(f => { f.count = 0; f.status = 'defeated'; });
  const friendly = engine.formations[friendlyId], enemy = engine.formations[enemyId];
  for (const f of [friendly, enemy]) {
    Object.assign(f, {count: 1000, initial: 1000, morale: 100, cohesion: 100, fatigue: 0, status: 'holding', command: 'hold', targetId: null});
    engine.setFormation([f.id], 'line');
    f.stance = 'line'; f.width = f._baseWidth; f.depth = f._baseDepth;
  }
  Object.assign(friendly, {x: 700, y: 800, angle: -Math.PI / 2});
  Object.assign(enemy, {x: 700, y: 570, angle: Math.PI / 2, ammo: 0});
  return {engine, friendly, enemy};
}

function validate(engine) {
  for (const f of engine.formations) {
    for (const key of ['x', 'y', 'angle', 'count', 'morale', 'width', 'depth', 'fatigue', 'cohesion', 'ammo', 'reload', 'range']) {
      assert.ok(Number.isFinite(f[key]), `${f.name}.${key} must be finite`);
    }
    assert.ok(Number.isInteger(f.count) && f.count >= 0 && f.count <= f.initial);
    for (const key of ['morale', 'fatigue', 'cohesion']) assert.ok(f[key] >= 0 && f[key] <= 100);
    assert.ok(Number.isInteger(f.ammo) && f.ammo >= 0 && f.ammo <= f.maxAmmo);
    assert.ok(!engine.terrain.sample(f.x, f.y).blocked, `${f.name} must stay on passable ground`);
  }
  const stats = engine.getStats();
  assert.equal(stats.friendly + stats.enemy, engine.formations.reduce((sum, f) => sum + f.count, 0));
}

for (const total of [0, 1, 23, 1001, 10000, 99999, 100000]) {
  const engine = new BattleEngine({id: 'cannae', ratio: 0.4}, total);
  assert.equal(engine.formations.length, 24);
  assert.equal(engine.formations.reduce((sum, f) => sum + f.initial, 0), total);
  assert.equal(engine.getStats().friendlyInitial, Math.round(total * 0.4));
  assert.equal(new Set(engine.formations.map(f => f.id)).size, 24);
  validate(engine);
}

const roster = new BattleEngine({id: 'austerlitz'}, 100000);
assert.equal(roster.formations.filter(f => f.type === 'artillery').length, 2);
assert.equal(roster.formations.filter(f => f.type === 'archers').length, 0);
assert.ok(roster.formations.filter(f => f.type === 'infantry').every(f => f.weapon === 'musket'));
assert.ok(roster.formations.find(f => f.type === 'artillery').count < roster.formations[1].count);
roster.setFormation([0, 1, 10], 'square');
assert.equal(roster.formations[1].stance, 'square');
assert.equal(roster.formations[1].width, roster.formations[1].depth);
assert.equal(roster.formations[0].stance, 'line', 'cavalry cannot form an infantry square');
assert.equal(roster.formations[10].stance, 'line', 'artillery cannot form an infantry square');
roster.setFormation([1], 'column');
assert.ok(roster.formations[1].depth > roster.formations[1].width);

const march = pair();
Object.assign(march.friendly, {x: 400, y: 1000, ammo: 0});
Object.assign(march.enemy, {x: 1700, y: 100});
march.engine.order([1], 1250, 1000);
advance(march.engine, 15);
assert.ok(march.friendly.x > 600, 'an order moves the formation');
assert.ok(march.friendly.fatigue > 5, 'marching causes fatigue');
const tired = march.friendly.fatigue, loose = march.friendly.cohesion;
march.engine.hold([1]);
const held = {x: march.friendly.x, y: march.friendly.y};
advance(march.engine, 12);
assert.equal(march.friendly.x, held.x);
assert.equal(march.friendly.y, held.y);
assert.ok(march.friendly.fatigue < tired, 'rest recovers fatigue');
assert.ok(march.friendly.cohesion > loose, 'rest restores cohesion');

const fresh = pair(), exhausted = pair();
for (const fixture of [fresh, exhausted]) {
  Object.assign(fixture.friendly, {x: 400, y: 1000, ammo: 0});
  Object.assign(fixture.enemy, {x: 1700, y: 100});
  fixture.engine.order([1], 1400, 1000);
}
exhausted.friendly.fatigue = 90;
advance(fresh.engine, 8); advance(exhausted.engine, 8);
assert.ok(fresh.friendly.x - 400 > (exhausted.friendly.x - 400) * 1.4, 'fatigue has a real movement penalty');

const volley = pair();
volley.engine.update(STEP);
assert.equal(volley.friendly.ammo, volley.friendly.maxAmmo - 1, 'a volley consumes one ammunition load');
assert.ok(volley.enemy.count < 1000, 'a volley causes casualties');
assert.ok(volley.engine.effects.some(effect => effect.type === 'musket'));
const ammoAfterShot = volley.friendly.ammo;
advance(volley.engine, 2);
assert.equal(volley.friendly.ammo, ammoAfterShot, 'reload prevents another immediate volley');
advance(volley.engine, 7);
assert.equal(volley.friendly.ammo, ammoAfterShot - 1, 'a loaded weapon can fire again');
volley.friendly.ammo = 0;
const survivors = volley.enemy.count;
advance(volley.engine, 12);
assert.equal(volley.enemy.count, survivors, 'empty ammunition stops ranged casualties');

const wrongFacing = pair();
wrongFacing.friendly.angle = Math.PI / 2;
advance(wrongFacing.engine, 2);
assert.equal(wrongFacing.friendly.ammo, wrongFacing.friendly.maxAmmo, 'a formation cannot fire behind itself');
const obstructed = pair();
const ally = obstructed.engine.formations[2];
Object.assign(ally, {x: 700, y: 680, count: 1000, initial: 1000, status: 'holding', command: 'hold', weapon: 'sword', range: 0, ammo: 0});
obstructed.engine.update(STEP);
assert.equal(obstructed.friendly.ammo, obstructed.friendly.maxAmmo, 'friendly ranks obstruct musket fire');
const hidden = pair();
hidden.engine.terrain.lineOfSight = () => false;
advance(hidden.engine, 1);
assert.equal(hidden.friendly.ammo, hidden.friendly.maxAmmo, 'terrain blocks ranged fire');

const exposed = pair();
const covered = pair(1, 13, flatTerrain((x, y) => y < 700 ? {cover: 0.4, type: 'forest', name: 'Woodland', speed: 0.58} : {}));
exposed.engine.update(STEP); covered.engine.update(STEP);
assert.ok(1000 - covered.enemy.count < 1000 - exposed.enemy.count, 'woodland cover reduces ranged casualties');
const downhill = pair(1, 13, flatTerrain((x, y) => ({elevation: y > 700 ? 65 : 0})));
const uphill = pair(1, 13, flatTerrain((x, y) => ({elevation: y < 700 ? 65 : 0})));
downhill.engine.update(STEP); uphill.engine.update(STEP);
assert.ok(downhill.enemy.count < uphill.enemy.count, 'firing from higher ground improves effectiveness');

const openMarch = pair(), forestMarch = pair(1, 13, flatTerrain(() => ({speed: 0.58, cover: 0.4, type: 'forest', name: 'Woodland'})));
for (const fixture of [openMarch, forestMarch]) {
  Object.assign(fixture.friendly, {x: 400, y: 1000, ammo: 0});
  Object.assign(fixture.enemy, {x: 1700, y: 100});
  fixture.engine.order([1], 1400, 1000);
  advance(fixture.engine, 8);
}
assert.ok(openMarch.friendly.x > forestMarch.friendly.x + 50, 'woodland slows movement');
assert.ok(forestMarch.friendly.fatigue > openMarch.friendly.fatigue, 'rough movement costs more fatigue');

function cavalryAttack(square) {
  const fixture = pair(1, 12);
  Object.assign(fixture.friendly, {x: 700, y: 700, ammo: 0});
  if (square) fixture.engine.setFormation([fixture.friendly.id], 'square');
  Object.assign(fixture.enemy, {x: 700, y: 700 - fixture.friendly.depth / 2 - fixture.enemy.depth / 2 - 2, momentum: 1});
  advance(fixture.engine, 10);
  return fixture.friendly.count;
}
assert.ok(cavalryAttack(true) > cavalryAttack(false), 'a cohesive square reduces cavalry casualties');

const river = new BattleEngine({id: 'cannae', ratio: 0.4}, 100000);
river._ai = () => {};
river.formations.forEach(f => {f.command = 'hold';});
const crossing = river.formations[0];
Object.assign(crossing, {x: 80, y: 850, targetX: 80, targetY: 850});
river.order([0], 330, 960);
let usedFord = false;
for (let i = 0; i < 3600 && Math.hypot(crossing.x - 330, crossing.y - 960) > 6; i++) {
  const before = {x: crossing.x, y: crossing.y};
  river.update(STEP);
  assert.ok(!river.terrain.sample(crossing.x, crossing.y).blocked, 'moving formation never enters the river');
  assert.ok(river.terrain.canTraverse(before.x, before.y, crossing.x, crossing.y), 'each movement segment avoids blocked water');
  usedFord ||= river.terrain.sample(crossing.x, crossing.y).type === 'ford';
}
assert.ok(usedFord, 'crossing the river uses its ford');
assert.ok(Math.hypot(crossing.x - 330, crossing.y - 960) < 8, 'the routed order reaches the far bank');

const first = new BattleEngine({id: 'hastings', seed: 42}, 100000);
const second = new BattleEngine({id: 'hastings', seed: 42}, 100000);
first.charge(ids); second.charge(ids);
advance(first, 25); advance(second, 25);
assert.equal(JSON.stringify(first.snapshot()), JSON.stringify(second.snapshot()), 'same seed and commands reproduce the same battle');
const saved = first.snapshot(), savedX = saved.formations[0].x;
first.formations[0].x++;
assert.equal(saved.formations[0].x, savedX, 'snapshots do not share formation objects');
assert.ok(saved.formations.every(f => Object.keys(f).every(key => !key.startsWith('_'))), 'recordings omit internal paths and counters');
if (first.effects.length) {
  const snapshotEffect = first.snapshot();
  const original = snapshotEffect.effects[0].x;
  first.effects[0].x++;
  assert.equal(snapshotEffect.effects[0].x, original, 'recorded effects are cloned');
}

for (const [id, ratio] of BATTLES) {
  const battle = new BattleEngine({id, ratio}, 100000);
  battle.charge(ids);
  for (let step = 0; step < 18010 && !battle.winner; step++) {
    battle.update(STEP);
    if (step % 120 === 0) validate(battle);
  }
  validate(battle);
  assert.ok(['friendly', 'enemy', 'draw'].includes(battle.winner), `${id} reaches a result`);
  assert.ok(battle.time > 110 && battle.time < 480, `${id} resolves within eight minutes with active armies`);
  assert.equal(battle.resultReason, 'army_routed', 'active armies resolve before the time limit');
  const end = JSON.stringify(battle.snapshot());
  advance(battle, 10);
  assert.equal(JSON.stringify(battle.snapshot()), end, 'finished battles freeze');
  console.log(`${id}: ${battle.winner} after ${battle.time.toFixed(1)} seconds`);
}

// Commanding the other army: the rosters swap, the ground and the rules do not.
for (const [id, ratio] of BATTLES) {
  const usual = new BattleEngine({id, ratio}, 10000), swapped = new BattleEngine({id, ratio, side: 1}, 10000);
  assert.equal(swapped.side, 1);
  for (let i = 0; i < 12; i++) {
    const mine = swapped.formations[i], theirs = usual.formations[12 + i];
    assert.equal(mine.team, 0); assert.equal(mine.id, i);
    assert.equal(mine.name, theirs.name, 'the player commands the second roster');
    assert.equal(mine.count, theirs.count, 'each army keeps its share of the soldiers');
    assert.equal(mine.x, theirs.x); assert.equal(mine.y, theirs.y); assert.equal(mine.angle, theirs.angle);
    assert.equal(swapped.formations[12 + i].name, usual.formations[i].name);
  }
  assert.equal(swapped.friendlyInitial, usual.enemyInitial);
  if (usual.objective) assert.equal(swapped.objective.holder, 1 - usual.objective.holder, 'the same army holds the ground');
  // The player's army now retreats north, toward its own edge of the field.
  const runner = swapped.formations[1]; runner.status = 'routing'; runner.morale = 5;
  const startY = runner.y; advance(swapped, 4);
  assert.ok(runner.y < startY, `${id}: a routed formation of the northern army runs north`);
  // Left alone, the opposing commander attacks rather than waiting forever.
  const passive = new BattleEngine({id, ratio, side: 1}, 10000);
  for (let step = 0; step < 18010 && !passive.winner; step++) { passive.update(STEP); if (step % 300 === 0) validate(passive); }
  // At Agincourt the English need only stand: a French army that never breaks them loses at dusk.
  if (id === 'agincourt') { assert.equal(passive.winner, 'enemy'); assert.ok(['army_routed', 'time_limit'].includes(passive.resultReason)); }
  else assert.equal(passive.resultReason, 'army_routed', `${id}: the opposing army forces a result`);
  assert.ok(passive.formations.filter(f => f.team === 1).some(f => f.kills > 0), `${id}: the opposing army fights`);
  const again = new BattleEngine({id, ratio, side: 1}, 10000);
  advance(again, passive.time);
  assert.equal(again.winner, passive.winner, 'the swapped battle is deterministic');
  console.log(`${id} from the other side, no orders: ${passive.winner} after ${passive.time.toFixed(1)} seconds`);
}

// The guided battle uses its own gentle difficulty; unknown names fall back to the default.
assert.equal(new BattleEngine({id: 'cannae', ratio: 0.4, difficulty: 'drill'}, 10000).difficulty, 'drill');
assert.equal(new BattleEngine({id: 'cannae', ratio: 0.4, difficulty: 'nonsense'}, 10000).difficulty, 'veteran');

// Deployment: before the first step the player may rearrange their army inside a zone.
for (const [id, ratio] of BATTLES) {
  for (const side of [0, 1]) {
    const battle = new BattleEngine({id, ratio, side}, 10000), zone = battle.deployment;
    assert.ok(battle.deploying, 'a new battle is in deployment');
    assert.ok(zone.x0 < zone.x1 && zone.y0 < zone.y1, 'the zone has an area');
    // Reinforcements still on the march are not on the field to be placed.
    const mine = battle.formations.filter(f => f.team === 0 && !f.away), foes = battle.formations.filter(f => f.team === 1 && !f.away);
    for (const late of battle.formations.filter(f => f.team === 0 && f.away)) assert.equal(battle.deployProblem([{id: late.id, x: mine[0].x, y: mine[0].y}]), 'zone');
    for (const f of mine) {
      assert.ok(f.x >= zone.x0 && f.x <= zone.x1 && f.y >= zone.y0 && f.y <= zone.y1, `${id}: ${f.name} starts inside the zone`);
      assert.equal(battle.deployProblem([{id: f.id, x: f.x, y: f.y}]), '', `${id}: ${f.name} may stay where it is`);
    }
    // The zone never reaches the enemy line.
    const south = mine[0].y > foes[0].y, edge = south ? zone.y0 : zone.y1;
    const foeFront = south ? Math.max(...foes.map(f => f.y)) : Math.min(...foes.map(f => f.y));
    const front = south ? Math.min(...mine.map(f => f.y)) : Math.max(...mine.map(f => f.y));
    assert.ok(Math.abs(edge - foeFront) >= Math.min(190, Math.abs(front - foeFront)), `${id}: the zone stops short of the enemy`);
    assert.equal(battle.deployProblem([{id: 12, x: foes[0].x, y: foes[0].y}]), 'zone', 'enemy formations cannot be placed');
    assert.equal(battle.deployProblem([{id: 0, x: mine[0].x, y: south ? zone.y0 - 30 : zone.y1 + 30}]), 'zone');
    assert.equal(battle.deployProblem([{id: 0, x: mine[1].x, y: mine[1].y}]), 'overlap', 'two formations cannot share ground');
    for (let x = zone.x0, wet = false; x <= zone.x1 && !wet; x += 20) for (let y = zone.y0; y <= zone.y1 && !wet; y += 20) {
      if (battle.terrain.sample(x, y).blocked) { wet = true; assert.equal(battle.deployProblem([{id: 0, x, y}]), 'water'); }
    }
    // Moving the whole army together keeps its shape, so only the zone can refuse it.
    const shift = south ? 40 : -40, all = mine.map(f => ({id: f.id, x: f.x, y: f.y + shift}));
    const fits = all.every(p => p.y >= zone.y0 && p.y <= zone.y1 && !battle.terrain.sample(p.x, p.y).blocked);
    assert.equal(battle.deployProblem(all), fits ? '' : battle.deployProblem(all));
    if (fits) assert.notEqual(battle.deployProblem(all), 'overlap');
    // A failed placement moves nothing.
    const before = JSON.stringify(battle.snapshot());
    assert.equal(battle.deploy([{id: 0, x: mine[0].x, y: mine[0].y + (south ? 20 : -20)}, {id: 2, x: mine[1].x, y: mine[1].y}]), 'overlap');
    assert.equal(JSON.stringify(battle.snapshot()), before, 'a refused deployment changes nothing');
    // A good one moves the formation, turns it, and leaves it holding.
    const f = mine.find(f => f.type === 'cavalry') || mine[0];
    let spot = null;
    for (let y = south ? zone.y1 - 30 : zone.y0 + 30; !spot && y > zone.y0 && y < zone.y1; y += south ? -25 : 25) {
      for (let x = zone.x0 + 80; !spot && x < zone.x1 - 80; x += 40) if (!battle.deployProblem([{id: f.id, x, y, angle: 0}])) spot = {x, y};
    }
    assert.ok(spot, `${id}: there is free ground in the zone`);
    assert.equal(battle.deploy([{id: f.id, x: spot.x, y: spot.y, angle: 0}]), '');
    assert.equal(f.x, spot.x); assert.equal(f.y, spot.y); assert.equal(f.angle, 0); assert.equal(f.command, 'hold');
    assert.equal(battle.time, 0, 'deploying costs no time');
    validate(battle);
    const first = battle.snapshot();
    assert.equal(first.formations[f.id].x, spot.x, 'the opening snapshot records the deployment');
    // Changing formation is free before the fighting starts.
    const foot = mine.find(m => m.type === 'infantry'), cohesion = foot.cohesion;
    battle.setFormation([foot.id], 'column');
    assert.equal(foot.cohesion, cohesion, 'forming up before battle costs nothing');
    advance(battle, 1);
    assert.ok(!battle.deploying, 'deployment ends with the first step');
    assert.equal(battle.deployProblem([{id: f.id, x: spot.x, y: spot.y}]), 'late');
    assert.equal(battle.deploy([{id: f.id, x: spot.x + 5, y: spot.y}]), 'late');
    // The same deployment replays the same battle.
    const twin = new BattleEngine({id, ratio, side}, 10000);
    twin.deploy([{id: f.id, x: spot.x, y: spot.y, angle: 0}]); twin.setFormation([foot.id], 'column');
    advance(twin, 1); advance(battle, 20); advance(twin, 20);
    assert.equal(JSON.stringify(twin.snapshot()), JSON.stringify(battle.snapshot()), 'deployment is deterministic');
  }
}

// Reinforcements: the Prussian corps reach Waterloo on a timetable and are inert until then.
{
  const battle = new BattleEngine({id: 'waterloo', ratio: 0.46, side: 1}, 10000);
  const late = battle.formations.filter(f => f.away);
  assert.equal(late.length, 3); assert.ok(late.every(f => f.team === 0 && f.count > 0));
  assert.equal(late.map(f => f.arrives).sort((a, b) => a - b).join(), '150,150,215');
  const start = late.map(f => ({x: f.x, y: f.y, count: f.count})), reserve = late.reduce((n, f) => n + f.count, 0);
  assert.equal(battle.getStats().friendlyReserve, reserve);
  assert.equal(battle.getStats().friendlyRouted, 0, 'a corps on the march has not run away');
  assert.equal(battle.getStats().friendlyActive + reserve, battle.getStats().friendly);
  battle.charge(late.map(f => f.id)); battle.order(late.map(f => f.id), 900, 600);
  advance(battle, 149);
  late.forEach((f, i) => {
    assert.ok(f.away, `${f.name} is still marching`);
    assert.equal(f.x, start[i].x); assert.equal(f.y, start[i].y); assert.equal(f.count, start[i].count, 'nothing can hurt a corps that is not on the field');
    assert.equal(f.kills, 0);
  });
  assert.ok(!battle.events.some(e => e.type === 'arrive'));
  assert.ok(!battle.formations.some(f => f.targetId != null && battle.formations[f.targetId].away), 'nobody targets an absent corps');
  advance(battle, 1.2);
  const here = late.filter(f => !f.away);
  assert.equal(here.length, 2, 'two corps arrive at 2:30');
  assert.equal(battle.events.filter(e => e.type === 'arrive').length, 2);
  assert.equal(battle.getStats().friendlyReserve, late.find(f => f.away).count);
  battle.charge(here.map(f => f.id));
  advance(battle, 20);
  assert.ok(here.every(f => f.x < 1720), 'once on the field they take orders and march');
  advance(battle, 46);
  assert.ok(late.every(f => !f.away), 'the last corps arrives at 3:35');
  assert.equal(battle.getStats().friendlyReserve, 0);
  validate(battle);
  // From the French side the same corps arrive as enemies and act on their own.
  const french = new BattleEngine({id: 'waterloo', ratio: 0.46}, 10000);
  assert.equal(french.getStats().enemyReserve, french.formations.filter(f => f.away).reduce((n, f) => n + f.count, 0));
  assert.ok(french.formations.filter(f => f.away).every(f => f.team === 1));
  advance(french, 190);
  const prussians = french.formations.filter(f => f.arrives === 150);
  assert.ok(prussians.length === 2 && prussians.every(f => !f.away));
  assert.ok(prussians.some(f => f.x < 1690), 'the enemy reinforcements advance without orders');
}

// Later waves wait their turn: the French third line at Agincourt stands until its time or until threatened.
{
  const battle = new BattleEngine({id: 'agincourt', ratio: 0.38}, 10000);
  const foes = battle.formations.filter(f => f.team === 1), third = foes.filter(f => f._after >= 95), first = foes.filter(f => !f._after);
  assert.ok(third.length >= 3 && first.length >= 2);
  advance(battle, 40);
  assert.ok(third.every(f => Math.hypot(f.x - f._homeX, f.y - f._homeY) < 12), 'the later waves have not moved');
  assert.ok(first.some(f => Math.hypot(f.x - f._homeX, f.y - f._homeY) > 80), 'the first wave is on its way');
}

// Longbows outrange ordinary bows, and stakes blunt a mounted charge only where they were planted.
{
  const battle = new BattleEngine({id: 'agincourt', ratio: 0.38}, 10000);
  const bows = battle.formations.filter(f => f.weapon === 'longbow');
  assert.equal(bows.length, 6); assert.ok(bows.every(f => f.stakes && f.team === 0 && /longbowmen/.test(f.label)));
  const plain = new BattleEngine({id: 'hastings', ratio: 0.5}, 10000).formations.find(f => f.weapon === 'bow');
  assert.ok(bows[0].range > plain.range && bows[0].maxAmmo > plain.maxAmmo, 'the longbow outranges the short bow and carries more arrows');
  const charge = (planted) => {
    const engine = new BattleEngine({id: 'agincourt', ratio: 0.38, side: 1, seed: 42}, 100000);
    engine._ai = () => {}; engine.fog = null; engine.objective = null; engine.terrain = flatTerrain();
    engine.formations.forEach(f => { f.count = 0; f.status = 'defeated'; });
    const horse = engine.formations.find(f => f.team === 0 && f.type === 'cavalry'), bow = engine.formations.find(f => f.team === 1 && f.stakes);
    for (const f of [horse, bow]) Object.assign(f, {count: 1000, initial: 1000, morale: 100, cohesion: 100, fatigue: 0, status: 'holding', command: 'hold', targetId: null, away: false, _after: 0});
    Object.assign(bow, {x: 700, y: 570, angle: Math.PI / 2, ammo: 0});
    Object.assign(horse, {x: 700, y: 800, angle: -Math.PI / 2});
    bow.stakeX = planted ? bow.x : bow.x + 300; bow.stakeY = bow.y;   // in the second case the stakes are far behind them
    engine.charge([horse.id], bow.id);
    advance(engine, 16);
    return {bow, horse};
  };
  const behind = charge(true), open = charge(false);
  assert.ok(open.horse.kills > 0, 'the charge reaches the archers');
  assert.ok(behind.bow.count > open.bow.count, 'stakes save archers from a frontal charge');
  assert.ok(behind.bow.cohesion > open.bow.cohesion, 'and keep their line from being ridden down');
  assert.equal(behind.bow.staked, true); assert.equal(open.bow.staked, false);
  // Redeploying before the battle plants the stakes in the new place.
  const moved = battle.formations.find(f => f.stakes), zone = battle.deployment;
  let spot = null;
  for (let y = zone.y1 - 30; !spot && y > zone.y0; y -= 25) for (let x = zone.x0 + 80; !spot && x < zone.x1 - 80; x += 40) {
    if (Math.hypot(x - moved.x, y - moved.y) > 120 && !battle.deployProblem([{id: moved.id, x, y}])) spot = {x, y};
  }
  assert.ok(spot); assert.equal(battle.deploy([{id: moved.id, x: spot.x, y: spot.y}]), '');
  assert.equal(moved.stakeX, spot.x); assert.equal(moved.stakeY, spot.y);
  advance(battle, 1); assert.equal(moved.staked, true, 'stakes go where the archers deploy');
}

// Where one army had to break the other, the clock decides against it.
for (const [id, ratio, side, expected] of [['agincourt', 0.38, 0, 'friendly'], ['agincourt', 0.38, 1, 'enemy'], ['waterloo', 0.46, 0, 'enemy'], ['waterloo', 0.46, 1, 'friendly']]) {
  const battle = new BattleEngine({id, ratio, side}, 10000);
  battle._ai = () => {};
  battle.time = battle.timeLimit - 1; advance(battle, 1.2);
  assert.equal(battle.resultReason, 'time_limit'); assert.equal(battle.winner, expected, `${id} side ${side}: the assailant loses at dusk`);
}

console.log('Engine checks passed: exact 100k counts, period weapons, fatigue/rest, volleys/ammo/reload, facing, friendly obstruction, terrain sight, cover/elevation, squares, ford paths, determinism, snapshots, complete battles, either army in command, deployment, reinforcements, later waves, stakes, and the dusk rule.');
