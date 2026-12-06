/* Native Canvas and WebGL call-contract checks. Requires @napi-rs/canvas.
   These checks do not claim to execute a GPU shader. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createCanvas} = require('@napi-rs/canvas');

let fakeGL = null;
function canvasElement() {
  const canvas = createCanvas(1, 1);
  const getContext = canvas.getContext.bind(canvas);
  canvas.getContext = type => type === 'webgl' ? fakeGL : getContext('2d');
  canvas.style = {};
  canvas.setAttribute = canvas.replaceWith = canvas.addEventListener = canvas.remove = () => {};
  return canvas;
}
global.window = global;
global.devicePixelRatio = 1;
global.getComputedStyle = () => ({position: 'relative'});
global.document = {createElement: canvasElement};
for (const file of ['terrain.js', 'engine.js', 'renderer.js']) {
  vm.runInThisContext(fs.readFileSync(path.join(__dirname, file), 'utf8'), {filename: file});
}
const container = {style: {}, appendChild() {},
  getBoundingClientRect: () => ({width: 1000, height: 650, left: 70, top: 90})};

const engine = new BattleEngine({id: 'austerlitz'}, 100000);
const renderer = new BattleRenderer(container);
renderer.setScenario({id: 'austerlitz'}, engine.terrain);
assert.equal(renderer.terrain, engine.terrain);
assert.equal(renderer.terrain.waters[0].x, 1450);
renderer.setFormations(engine.formations);
renderer.render(engine.formations, new Set([2]), {time: 0});
assert.equal(renderer.stats.drawnSoldiers, 100000);
const artillery = engine.formations.find(f => f.type === 'artillery');
assert(artillery, 'Austerlitz has an artillery battery');
assert.equal(renderer.soldierKind(artillery), 5, 'Soldier points represent gun crew, not one cannon each');
assert.equal(renderer.soldierKind(engine.formations[2]), 3, 'Musket identity comes from weapon, not generic infantry type');
const screen = renderer.worldToScreen(950, 530);
const world = renderer.screenToWorld(screen.x + 70, screen.y + 90);
assert(Math.hypot(world.x - 950, world.y - 530) < 1e-8);
const anchor = renderer.screenToWorld(570, 390);
renderer.zoomAt(570, 390, 100);
assert.equal(renderer.view.zoom, 12);
const after = renderer.screenToWorld(570, 390);
assert(Math.hypot(after.x-anchor.x, after.y-anchor.y) < 1e-8);
renderer.view.cx = engine.formations[2].x;
renderer.view.cy = engine.formations[2].y;
const effects = ['arrow', 'musket', 'cannon', 'impact'].map((type, id) => ({
  id, type, x: renderer.view.cx, y: renderer.view.cy, tx: renderer.view.cx + 80,
  ty: renderer.view.cy - 100, time: 0, life: 1
}));
engine.formations[2].count -= 7;
renderer.render(engine.formations, new Set([2]), {time: .3, effects, selectionRect: {x: 200,y: 200,w: -100,h: -80}});
assert.equal(renderer.stats.drawnSoldiers, 99993);
assert(renderer.scarCanvas.getContext('2d').getImageData(0,0,1800,1200).data.some((n,i) => i % 4 === 3 && n > 0));
renderer.render(engine.formations, new Set(), {time: .1});
assert(!renderer.scarCanvas.getContext('2d').getImageData(0,0,1800,1200).data.some((n,i) => i % 4 === 3 && n > 0), 'Seeking backward clears future casualty marks');
renderer.destroy();

let vertices;
const draws = [];
const shaders = [];
const contacts = [];
fakeGL = new Proxy({
  ARRAY_BUFFER: 34962, STATIC_DRAW: 35044, POINTS: 0,
  VERTEX_SHADER: 35633, FRAGMENT_SHADER: 35632,
  createShader: () => ({}), shaderSource: (_, source) => shaders.push(source),
  getShaderParameter: () => true, createProgram: () => ({}), getProgramParameter: () => true,
  createBuffer: () => ({}), getUniformLocation: (_, name) => name, getAttribLocation: () => 0,
  bufferData: (_, data) => { vertices = data; },
  drawArrays: (_, start, count) => draws.push({start, count}),
  uniform3fv: (location, values) => { if (location === 'u_contact') contacts.push(Array.from(values)); }
}, {get: (object, key) => key in object ? object[key] : () => {}});
const gpu = new BattleRenderer(container);
gpu.setScenario({id: 'austerlitz'}, engine.terrain);
gpu.setFormations(engine.formations);
gpu.render(engine.formations, new Set(), {time: .3, effects});
assert.equal(vertices.length, 200000);
assert(vertices.every(Number.isFinite));
assert.equal(draws.length, 24);
assert.equal(draws.reduce((sum, draw) => sum + draw.count, 0), 99993);
assert(shaders.every(source => source.includes('uniform mediump vec2 u_rotation;')));
assert(shaders.every(source => source.includes('varying mediump float v_shade;')));
assert(shaders.some(source => source.includes('uniform vec3 u_contact[3];')));
assert.equal(contacts.length, 24, 'every formation is drawn with its lines of contact');
assert(contacts.every(lines => lines.length === 9 && lines.every(Number.isFinite)));
assert(contacts.every(lines => lines[2] === 1e6), 'armies that have not met have no line to stop at');

// Soldier-level contact: enemies that touch stop at one shared line.
{
  const near = (a, b) => Math.abs(a - b) < 1e-9;
  const A = {id: 0, team: 0, count: 100, x: 500, y: 500, angle: -Math.PI / 2, width: 120, depth: 40, status: 'fighting'};
  const B = {id: 12, team: 1, count: 100, x: 500, y: 464, angle: Math.PI / 2, width: 80, depth: 40, status: 'fighting'};
  let lines = gpu.contactLines([A, B]);
  const a = lines.get(0)[0], b = lines.get(12)[0];
  assert(near(a[0], 0) && near(a[1], -1) && near(a[2], 18), 'the line sits in the middle of a 4 m overlap');
  assert(near(b[0], 0) && near(b[1], 1) && near(b[2], 18));
  assert(near(A.y + a[1] * a[2], B.y + b[1] * b[2]), 'both formations stop at the same line');
  B.y = 458; lines = gpu.contactLines([A, B]);
  assert(near(lines.get(0)[0][2], 21) && near(lines.get(12)[0][2], 21), 'a narrow gap is split between them');
  B.y = 420; assert.equal(gpu.contactLines([A, B]).size, 0, 'formations apart are left alone');
  B.y = 464;
  for (const change of [{team: 0}, {status: 'routing'}, {away: true}, {fled: true}, {count: 0}]) {
    assert.equal(gpu.contactLines([A, {...B, ...change}]).size, 0, 'friends, routers and absent formations do not block');
  }
  // A charge into the end of the line stops at the flank, not the front.
  const C = {id: 13, team: 1, count: 100, x: 578, y: 500, angle: Math.PI, width: 60, depth: 40, status: 'fighting'};
  const flank = gpu.contactLines([A, C]).get(0)[0];
  assert(near(flank[0], 1) && near(flank[1], 0) && near(flank[2], 59));
  // Surrounded formations keep their three deepest contacts.
  const ring = [B, C, {...C, id: 14, x: 422, angle: 0}, {...B, id: 15, y: 538, angle: -Math.PI / 2}];
  lines = gpu.contactLines([A, ...ring]);
  assert.equal(lines.get(0).length, 3);
  assert(lines.get(0).every(line => line[3] >= 2));
  gpu.render([{...engine.formations[0], ...A}, {...engine.formations[12], ...B}], new Set(), {time: .4});
  assert(near(contacts.at(-2)[2], 18) && near(contacts.at(-1)[2], 18) && contacts.at(-1)[5] === 1e6, 'the lines reach the shader');
}
gpu.destroy();
console.log('PASS renderer: shared terrain, 100k buffers and survivor counts, troop identities, detail zoom, coordinate transforms, effects, casualty marks and replay reset, matching shader precision, shared lines of contact.');
