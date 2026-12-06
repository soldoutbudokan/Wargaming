/* Field Command — dependency-free battlefield renderer.
   Painted relief terrain on a cached canvas, one GPU draw call per formation,
   and a 2D overlay for banners, orders and battle effects. */
(function () {
  'use strict';

  const WORLD_W = 1800;
  const WORLD_H = 1200;
  const MARGIN = 300;       // painted ground beyond the playable field
  const MAP_SCALE = 1.5;    // map pixels per world unit
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const hex = value => { const n = parseInt(value.slice(1), 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const rgba = (c, a) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${a})`;
  const shade = (c, k) => [clamp(c[0] * k, 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * k, 0, 255)];
  const blend = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];

  // Each battle has its own ground, foliage and army colours.
  const PALETTES = {
    cannae: {
      teams: [{main: '#3d6db8', trim: '#efe4c8'}, {main: '#c2402f', trim: '#e2b24c'}],
      ground: ['#c9b678', '#aeae66', '#dcc98f'], far: '#7d7652', snow: null,
      water: ['#3f7888', '#74a9ad'], bank: '#c2ad7c',
      trees: ['#6d7d3e', '#566a30', '#879150', '#7a8a45'],
      fields: ['#cdb565', '#b7a85a', '#dcc98a', '#a9a45d', '#c4a04e'],
      roof: ['#b98f58', '#8d6b3f'], hedge: '#6b7340', clouds: 0.15
    },
    hastings: {
      teams: [{main: '#3565ad', trim: '#e6c55c'}, {main: '#cf8a1e', trim: '#8d2b1f'}],
      ground: ['#86a052', '#6f8e45', '#a8ad66'], far: '#56683f', snow: null,
      water: ['#3f7384', '#78a7a6'], bank: '#8f8a5a',
      trees: ['#4f7436', '#3f632e', '#7d8a3a', '#a8782e', '#b9912f', '#5d7d3a'],
      fields: ['#9bb05a', '#b3b262', '#7f9a4a', '#c2b56c', '#8ca552'],
      roof: ['#b89c5e', '#8d7442'], hedge: '#3f5a2b', clouds: 0.19
    },
    austerlitz: {
      teams: [{main: '#3560c4', trim: '#f3efe4'}, {main: '#5c9e3c', trim: '#f0dca6'}],
      ground: ['#8b9173', '#7a846a', '#a4a78d'], far: '#5d6453', snow: '#e3e6dd',
      water: ['#7f9da3', '#b9cdcc'], bank: '#8f8c74',
      trees: ['#48573f', '#3b4a38', '#55634a', '#4a5340'],
      fields: ['#9a9a78', '#8a8f70', '#a9a688', '#7f8468', '#b3ae8f'],
      roof: ['#a5563b', '#7c3f2c'], hedge: '#5c6048', clouds: 0.1
    }
  };
  // `base` names the family of ground detail a battle shares: dry plain, green fields or winter.
  PALETTES.cannae.base = 'cannae'; PALETTES.cannae.seed = 216; PALETTES.cannae.label = ['APULIAN PLAIN', 1010, 215];
  PALETTES.hastings.base = 'hastings'; PALETTES.hastings.seed = 1066;
  PALETTES.austerlitz.base = 'austerlitz'; PALETTES.austerlitz.seed = 1805;
  PALETTES.gaugamela = {
    base: 'cannae', seed: 331, label: ['PLAIN OF GAUGAMELA', 900, 615],
    teams: [{main: '#8a4aa8', trim: '#f0e2b6'}, {main: '#c9891f', trim: '#1f6f78'}],
    ground: ['#d2bb84', '#c2ac74', '#e2cf9c'], far: '#8a7c58', snow: null,
    water: ['#4a8088', '#7fb0ae'], bank: '#c8b488',
    trees: ['#7c8446', '#69733a', '#909552', '#84894a'],
    fields: ['#d6c184', '#c9b274', '#e0cd96', '#bfa96c', '#d0b878'],
    roof: ['#c9a876', '#9a7c50'], hedge: '#787a48', clouds: 0.08
  };
  PALETTES.agincourt = {
    base: 'hastings', seed: 1415,
    teams: [{main: '#b6332b', trim: '#ecca62'}, {main: '#2f5bb0', trim: '#ecca62'}],
    ground: ['#8c8f58', '#7b7f4c', '#a09a66'], far: '#585c40', snow: null,
    water: ['#46707c', '#7aa2a0'], bank: '#8a845a',
    trees: ['#6f6a34', '#5a5a2e', '#8c7a34', '#a8782e', '#98602a', '#66663a'],
    fields: ['#94905a', '#86804e', '#a69a64', '#7a7848', '#8f8656'],
    roof: ['#a88c58', '#7e6840'], hedge: '#4c5230', clouds: 0.26
  };
  PALETTES.waterloo = {
    base: 'hastings', seed: 1815,
    teams: [{main: '#3158b4', trim: '#f2ede0'}, {main: '#b83b30', trim: '#f0e4c4'}],
    ground: ['#8fa458', '#7e9449', '#b4b468'], far: '#5b6c42', snow: null,
    water: ['#46768a', '#7ea8aa'], bank: '#8e8c5c',
    trees: ['#4c7034', '#40622e', '#5f7f3a', '#6c8640'],
    fields: ['#a6b25c', '#c4b866', '#8aa04c', '#cfc070', '#98aa54'],
    roof: ['#b0583c', '#84402c'], hedge: '#415c2c', clouds: 0.22
  };

  function random(seed) {
    return function () {
      seed |= 0;
      seed = seed + 0x6D2B79F5 | 0;
      let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  // Tileable value noise on a 64-cell lattice.
  function noiseField(seed) {
    const size = 64, table = new Float32Array(size * size), rng = random(seed);
    for (let i = 0; i < table.length; i++) table[i] = rng();
    const at = (x, y) => table[(y & 63) * size + (x & 63)];
    const value = (x, y) => {
      const xi = Math.floor(x), yi = Math.floor(y);
      let fx = x - xi, fy = y - yi;
      fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
    return (x, y) => value(x, y) * 0.55 + value(x * 2.13 + 7.1, y * 2.13 + 3.7) * 0.3 + value(x * 4.7 + 1.3, y * 4.7 + 9.2) * 0.15;
  }

  function roundedRect(ctx, x, y, w, h, radius) {
    const r = Math.min(radius, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  // Formations this close are treated as touching, so loose ranks do not mingle across a narrow gap.
  const CONTACT_GAP = 5;
  const NO_CONTACT = new Float32Array([0, 0, 1e6, 0, 0, 1e6, 0, 0, 1e6]);

  const VERTEX_SHADER = `
    precision highp float;
    attribute vec2 a_offset;
    uniform vec2 u_position;
    uniform vec2 u_extent;
    uniform vec2 u_camera;
    uniform vec2 u_resolution;
    uniform mediump vec2 u_rotation;
    uniform vec2 u_trailPosition;
    uniform vec2 u_trailRotation;
    uniform vec2 u_foe;
    uniform float u_reach;
    uniform float u_engaged;
    uniform float u_scale;
    uniform float u_size;
    uniform float u_spacing;
    uniform float u_time;
    uniform float u_moving;
    uniform float u_disorder;
    uniform float u_rout;
    uniform float u_seed;
    uniform vec3 u_contact[3];
    varying mediump float v_shade;
    varying mediump float v_hash;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main() {
      float h1 = hash(a_offset * 91.7 + u_seed);
      float h2 = hash(a_offset.yx * 57.3 + u_seed + 3.1);
      vec2 p = a_offset * u_extent;
      // Loose ranks: nobody stands exactly on the grid, less so when shaken.
      p += (vec2(h1, h2) - .5) * u_spacing * (.42 + u_disorder * 2.0 + u_rout * 3.2);
      p *= 1.0 + u_rout * .32;
      // Marching stride along the line of advance (local -y is the front).
      float stride = u_time * (8.0 + u_rout * 5.0) + h1 * 6.2832;
      p += vec2(cos(stride * .5) * .1, sin(stride) * .2) * u_spacing * u_moving;
      vec2 now = u_position + vec2(p.x * u_rotation.x - p.y * u_rotation.y,
                                   p.x * u_rotation.y + p.y * u_rotation.x);
      vec2 then = u_trailPosition + vec2(p.x * u_trailRotation.x - p.y * u_trailRotation.y,
                                         p.x * u_trailRotation.y + p.y * u_trailRotation.x);
      // Rear ranks and slower men trail the standard when the formation moves or wheels.
      float lag = clamp(h2 * .65 + (a_offset.y + .5) * .45, 0.0, 1.0);
      vec2 world = mix(now, then, lag);
      // Men nearest the enemy press in, give ground and press in again.
      float near = smoothstep(-.15, 1.0, dot(world - u_position, u_foe) / max(u_reach, 1.0));
      float surge = .55 + .65 * sin(u_time * 5.5 + h1 * 6.2832);
      world += u_foe * u_engaged * near * u_spacing * surge;
      world += vec2(-u_foe.y, u_foe.x) * u_engaged * near * u_spacing * .32 * sin(u_time * 4.1 + h2 * 6.2832);
      // Nobody walks through the enemy: men who would cross a line of contact crowd up behind it.
      for (int i = 0; i < 3; i++) {
        vec3 line = u_contact[i];
        float over = dot(world - u_position, line.xy) - line.z;
        if (over > 0.0) world -= line.xy * (over * (1.0 + .3 * h2) + u_spacing * (h1 * .9 - .4) * min(1.0, over / u_spacing));
      }
      vec2 screen = (world - u_camera) * u_scale;
      gl_Position = vec4(screen.x * 2.0 / u_resolution.x, -screen.y * 2.0 / u_resolution.y, 0.0, 1.0);
      gl_PointSize = u_size;
      v_shade = .8 + h2 * .36;
      v_hash = h1;
    }
  `;

  const FRAGMENT_SHADER = `
    precision mediump float;
    uniform vec3 u_color;
    uniform vec3 u_trim;
    uniform mediump vec2 u_rotation;
    uniform float u_kind;
    uniform float u_detail;
    uniform float u_alpha;
    varying mediump float v_shade;
    varying mediump float v_hash;
    float oval(vec2 p, vec2 r) { return 1.0 - smoothstep(.87, 1.0, length(p / r)); }
    float box(vec2 p, vec2 r) {
      vec2 d = abs(p) - r;
      return 1.0 - smoothstep(-.018, .018, max(d.x, d.y));
    }
    void main() {
      vec2 p = (gl_PointCoord - vec2(.5)) * 2.0;
      vec2 q = vec2(p.x * u_rotation.x + p.y * u_rotation.y,
                   -p.x * u_rotation.y + p.y * u_rotation.x);
      if (u_detail < .5) {
        // Distant view: a lit bead with a lighter head toward the front.
        float d = length(p);
        if (d > 1.0) discard;
        float a = 1.0 - smoothstep(.7, 1.0, d);
        vec3 color = u_color * v_shade * (1.0 - .38 * smoothstep(.3, 1.0, d));
        color += vec3(.16) * (1.0 - smoothstep(0.0, .55, length(p - vec2(-.3, -.32))));
        float head = (1.0 - smoothstep(.2, .42, length(q - vec2(0.0, -.3)))) * u_detail * 2.0;
        color = mix(color, u_trim * (.75 + .25 * v_shade), clamp(head, 0.0, 1.0));
        gl_FragColor = vec4(color * a, a) * u_alpha;
        return;
      }
      vec3 color = vec3(.13, .12, .09);
      float a = oval(q - vec2(.09, .2), vec2(.45, .64)) * .3;
      float body = oval(q - vec2(0.0, .1), vec2(.23, .35));
      float head = oval(q - vec2(0.0, -.22), vec2(.2, .18));
      float shield = oval(q - vec2(-.25, .08), vec2(.2, .28));
      float weapon = box(q - vec2(.31, -.11), vec2(.027, .74));
      float boots = max(oval(q - vec2(-.12, .49), vec2(.08, .18)),
                        oval(q - vec2(.12, .49), vec2(.08, .18)));
      float belts = 0.0;
      float plume = 0.0;
      if (u_kind > .5 && u_kind < 1.5) {
        float horse = oval(q - vec2(0.0, .12), vec2(.31, .57));
        horse = max(horse, oval(q - vec2(0.0, -.49), vec2(.16, .27)));
        horse = max(horse, box(q - vec2(-.29, .19), vec2(.07, .31)));
        horse = max(horse, box(q - vec2(.29, .19), vec2(.07, .31)));
        vec3 coat = v_hash < .5 ? vec3(.36, .25, .15) : v_hash < .8 ? vec3(.2, .15, .11) : vec3(.56, .54, .5);
        color = mix(color, coat * v_shade, horse);
        a = max(a, horse);
        float cloth = box(q - vec2(0.0, .2), vec2(.24, .2)) * horse;
        color = mix(color, u_trim * .8, cloth * .7);
        body = oval(q - vec2(0.0, .09), vec2(.2, .23));
        head = oval(q - vec2(0.0, -.14), vec2(.15, .14));
        shield *= .7;
        boots = 0.0;
      } else if (u_kind > 1.5 && u_kind < 2.5) {
        float bow = length((q - vec2(.12, -.05)) / vec2(.34, .61));
        weapon = (1.0 - smoothstep(.06, .13, abs(bow - 1.0))) * step(.12, q.x);
        weapon = max(weapon, box(q - vec2(.13, -.05), vec2(.018, .57)));
        shield = 0.0;
      } else if (u_kind > 2.5 && u_kind < 3.5) {
        weapon = box(q - vec2(.26, -.13), vec2(.038, .7));
        shield = 0.0;
        belts = max(box(vec2(q.x + q.y - .1, q.x - q.y + .1) * .7071, vec2(.035, .3)),
                    box(vec2(q.x - q.y + .1, q.x + q.y - .1) * .7071, vec2(.035, .3))) * body;
        plume = oval(q - vec2(0.0, -.36), vec2(.07, .08));
      } else if (u_kind > 3.5 && u_kind < 4.5) {
        float wheels = max(oval(q - vec2(-.38, .08), vec2(.13, .34)),
                           oval(q - vec2(.38, .08), vec2(.13, .34)));
        float carriage = box(q - vec2(0.0, .21), vec2(.29, .27));
        float barrel = box(q - vec2(0.0, -.17), vec2(.13, .62));
        color = mix(color, vec3(.26, .21, .14), carriage);
        color = mix(color, vec3(.13, .15, .13), max(wheels, barrel));
        a = max(a, max(carriage, max(wheels, barrel)));
        float glint = box(q - vec2(-.04, -.25), vec2(.025, .48));
        color = mix(color, vec3(.48, .48, .35), glint);
        if (a < .01) discard;
        gl_FragColor = vec4(color * a, a) * u_alpha;
        return;
      } else if (u_kind > 4.5) {
        weapon = 0.0;
        shield = 0.0;
        belts = box(vec2(q.x + q.y - .1, q.x - q.y + .1) * .7071, vec2(.035, .3)) * body;
      }
      color = mix(color, vec3(.13, .14, .11), boots); a = max(a, boots);
      vec3 coat = u_color * v_shade;
      coat += vec3(.14) * (1.0 - smoothstep(0.0, .3, length(q - vec2(-.08, 0.0))));
      color = mix(color, coat, body); a = max(a, body);
      color = mix(color, u_trim, belts);
      color = mix(color, vec3(.38, .26, .14), weapon); a = max(a, weapon);
      vec3 shieldColor = mix(u_trim, u_color, step(.55, v_hash) * .75);
      color = mix(color, shieldColor * (.8 + .2 * v_shade), shield); a = max(a, shield);
      float shieldBoss = oval(q - vec2(-.25, .04), vec2(.07, .09)) * step(.1, shield);
      color = mix(color, vec3(.72, .66, .46), shieldBoss);
      vec3 helmet = u_kind > 2.5 ? vec3(.12, .13, .13) : vec3(.62, .6, .52);
      helmet *= .8 + .32 * clamp(-q.x - q.y, 0.0, 1.0);
      color = mix(color, helmet, head); a = max(a, head);
      color = mix(color, u_trim, plume); a = max(a, plume);
      if (a < .01) discard;
      gl_FragColor = vec4(color * a, a) * u_alpha;
    }
  `;

  const UNIFORMS = ['contact', 'position', 'extent', 'camera', 'resolution', 'rotation', 'trailPosition', 'trailRotation', 'foe', 'reach',
    'engaged', 'scale', 'size', 'spacing', 'time', 'moving', 'disorder', 'rout', 'seed', 'color', 'trim', 'kind', 'detail', 'alpha'];

  class BattleRenderer {
    constructor(container) {
      this.container = container;
      this.view = { cx: 900, cy: 600, zoom: 1 };
      this.width = 1;
      this.height = 1;
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.formations = [];
      this.batches = new Map();
      this.stats = { renderer: 'Canvas', drawnSoldiers: 0 };
      this.scenario = {};
      this.layers = [];
      if (getComputedStyle(container).position === 'static') container.style.position = 'relative';
      container.style.overflow = 'hidden';
      this.terrainCanvas = this.createCanvas('battle-terrain');
      this.troopCanvas = this.createCanvas('battle-troops');
      this.overlayCanvas = this.createCanvas('battle-overlay');
      this.terrainContext = this.terrainCanvas.getContext('2d', { alpha: false });
      this.overlayContext = this.overlayCanvas.getContext('2d');
      this.mapCanvas = document.createElement('canvas');
      this.mapCanvas.width = (WORLD_W + MARGIN * 2) * MAP_SCALE;
      this.mapCanvas.height = (WORLD_H + MARGIN * 2) * MAP_SCALE;
      this.miniCanvas = document.createElement('canvas');
      this.miniCanvas.width = 360;
      this.miniCanvas.height = 240;
      this.scarCanvas = document.createElement('canvas');
      this.scarCanvas.width = WORLD_W;
      this.scarCanvas.height = WORLD_H;
      this.previousCounts = new Map();
      this.stamped = new Set();
      this.lastRenderTime = 0;
      this.lastFrameClock = 0;
      this.spriteCache = new Map();
      this.puffs = new Map();
      this.palette = PALETTES.cannae;
      this.setupGL();
      this.resize();
      this.setScenario({ id: 'cannae' });
      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.resize());
        this.resizeObserver.observe(container);
      }
    }

    createCanvas(className) {
      const canvas = document.createElement('canvas');
      canvas.className = className;
      canvas.setAttribute('aria-hidden', 'true');
      Object.assign(canvas.style, {
        position: 'absolute', inset: '0', width: '100%', height: '100%',
        pointerEvents: 'none', display: 'block'
      });
      this.container.appendChild(canvas);
      this.layers.push(canvas);
      return canvas;
    }

    setupGL() {
      try {
        const gl = this.troopCanvas.getContext('webgl', {
          alpha: true, antialias: false, premultipliedAlpha: true,
          depth: false, stencil: false, preserveDrawingBuffer: false
        });
        if (!gl) throw new Error('WebGL unavailable');
        const compile = (source, type) => {
          const shader = gl.createShader(type);
          gl.shaderSource(shader, source);
          gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
            const error = gl.getShaderInfoLog(shader);
            gl.deleteShader(shader);
            throw new Error(error);
          }
          return shader;
        };
        const vs = compile(VERTEX_SHADER, gl.VERTEX_SHADER);
        const fs = compile(FRAGMENT_SHADER, gl.FRAGMENT_SHADER);
        const program = gl.createProgram();
        gl.attachShader(program, vs);
        gl.attachShader(program, fs);
        gl.linkProgram(program);
        gl.deleteShader(vs);
        gl.deleteShader(fs);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('WebGL program unavailable');
        this.gl = gl;
        this.program = program;
        this.buffer = gl.createBuffer();
        this.uniforms = {};
        for (const name of UNIFORMS) this.uniforms[name] = gl.getUniformLocation(program, 'u_' + name);
        this.offsetLocation = gl.getAttribLocation(program, 'a_offset');
        const range = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE);
        this.maxPointSize = range && range[1] > 8 ? range[1] : 64;
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        this.stats.renderer = 'WebGL';
        this.troopCanvas.addEventListener('webglcontextlost', event => {
          event.preventDefault();
          this.contextLost = true;
        });
        this.troopCanvas.addEventListener('webglcontextrestored', () => {
          this.contextLost = false;
          this.setupGL();
          this.setFormations(this.formations);
        });
      } catch (error) {
        if (typeof console !== 'undefined' && this.stats.renderer !== 'Canvas') console.warn(error);
        // A context of another type cannot be acquired after a failed WebGL setup.
        const replacement = document.createElement('canvas');
        replacement.className = this.troopCanvas.className;
        replacement.style.cssText = this.troopCanvas.style.cssText;
        replacement.setAttribute('aria-hidden', 'true');
        this.troopCanvas.replaceWith(replacement);
        this.layers[1] = replacement;
        this.troopCanvas = replacement;
        this.gl = null;
        this.troopContext = replacement.getContext('2d');
        this.stats.renderer = 'Canvas';
      }
    }

    resize() {
      const rect = this.container.getBoundingClientRect();
      this.width = Math.max(1, rect.width);
      this.height = Math.max(1, rect.height);
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      this.fitScale = Math.min(this.width / WORLD_W, this.height / WORLD_H);
      for (const canvas of this.layers) {
        const w = Math.round(this.width * this.dpr);
        const h = Math.round(this.height * this.dpr);
        if (canvas.width !== w) canvas.width = w;
        if (canvas.height !== h) canvas.height = h;
      }
      if (this.gl) this.gl.viewport(0, 0, this.troopCanvas.width, this.troopCanvas.height);
    }

    get scale() { return this.fitScale * this.view.zoom; }

    screenToWorld(clientX, clientY) {
      const rect = this.container.getBoundingClientRect();
      return {
        x: (clientX - rect.left - this.width / 2) / this.scale + this.view.cx,
        y: (clientY - rect.top - this.height / 2) / this.scale + this.view.cy
      };
    }

    worldToScreen(x, y) {
      return {
        x: (x - this.view.cx) * this.scale + this.width / 2,
        y: (y - this.view.cy) * this.scale + this.height / 2
      };
    }

    zoomAt(clientX, clientY, factor) {
      const before = this.screenToWorld(clientX, clientY);
      this.view.zoom = clamp(this.view.zoom * factor, .65, 12);
      const after = this.screenToWorld(clientX, clientY);
      this.view.cx += before.x - after.x;
      this.view.cy += before.y - after.y;
      this.constrainView();
    }

    pan(dx, dy) {
      this.view.cx -= dx / this.scale;
      this.view.cy -= dy / this.scale;
      this.constrainView();
    }

    constrainView() {
      this.view.cx = clamp(this.view.cx, -150, WORLD_W + 150);
      this.view.cy = clamp(this.view.cy, -150, WORLD_H + 150);
    }

    resetView() {
      this.view.cx = WORLD_W / 2;
      this.view.cy = WORLD_H / 2;
      this.view.zoom = 1;
    }

    // World rectangle currently on screen.
    viewBounds() {
      const halfW = this.width / 2 / this.scale, halfH = this.height / 2 / this.scale;
      return { x: this.view.cx - halfW, y: this.view.cy - halfH, w: halfW * 2, h: halfH * 2 };
    }

    setScenario(scenario, terrain) {
      this.scenario = scenario || {};
      const id = String(this.scenario.id || 'cannae').toLowerCase();
      this.palette = PALETTES[id] || PALETTES[id.includes('auster') ? 'austerlitz' : id.includes('hasting') ? 'hastings' : 'cannae'];
      this.terrainVariant = this.palette.base;
      // The player's army is always team 0; when it is the second army its colours swap with it.
      this.side = this.scenario.side === 1 ? 1 : 0;
      this.teamColors = (this.side ? [this.palette.teams[1], this.palette.teams[0]] : this.palette.teams).map(team => ({
        main: team.main, trim: team.trim,
        gl: hex(team.main).map(n => n / 255), glTrim: hex(team.trim).map(n => n / 255)
      }));
      this.terrain = terrain || (window.FieldTerrain ? new window.FieldTerrain(this.scenario.id || 'cannae') : null);
      this.scarCanvas.getContext('2d').clearRect(0, 0, WORLD_W, WORLD_H);
      this.previousCounts.clear();
      this.stamped.clear();
      this.spriteCache.clear();
      this.lastRenderTime = 0;
      this.terrainDirty = true;   // painted on the next frame
      this.resetView();
    }

    setFormations(formations) {
      this.formations = formations;
      this.batches.clear();
      this.previousCounts.clear();
      let total = 0;
      for (const f of formations) total += Math.max(0, Math.floor(f.initial || f.count || 0));
      const offsets = new Float32Array(total * 2);
      let start = 0;
      for (const f of formations) {
        const count = Math.max(0, Math.floor(f.initial || f.count || 0));
        const aspect = Math.max(.15, (f.width || 100) / (f.depth || 60));
        const columns = Math.max(1, Math.ceil(Math.sqrt(count * aspect)));
        const rows = Math.max(1, Math.ceil(count / columns));
        const rng = random((Number(f.id) || start + 1) * 173 + 42);
        const points = new Float32Array(count * 2);
        for (let i = 0; i < count; i++) {
          points[i * 2] = ((i % columns) + .5 + (rng() - .5) * .15) / columns - .5;
          points[i * 2 + 1] = (Math.floor(i / columns) + .5 + (rng() - .5) * .15) / rows - .5;
        }
        // Randomize draw order once so casualties thin a formation evenly.
        for (let i = count - 1; i > 0; i--) {
          const j = Math.floor(rng() * (i + 1));
          const x = points[i * 2];
          const y = points[i * 2 + 1];
          points[i * 2] = points[j * 2];
          points[i * 2 + 1] = points[j * 2 + 1];
          points[j * 2] = x;
          points[j * 2 + 1] = y;
        }
        offsets.set(points, start * 2);
        this.batches.set(f.id, { start, initial: count, points, tile: null, tileCount: -1, trail: null });
        start += count;
      }
      if (this.gl && !this.contextLost) {
        this.gl.bindBuffer(this.gl.ARRAY_BUFFER, this.buffer);
        this.gl.bufferData(this.gl.ARRAY_BUFFER, offsets, this.gl.STATIC_DRAW);
      }
    }

    // ---- Terrain painting -------------------------------------------------

    // Hill profile shared with FieldTerrain, extended past the map edge.
    elevationAt(x, y) {
      let elevation = 0;
      for (const hill of (this.terrain ? this.terrain.hills : [])) {
        const q = ((x - hill.x) / hill.rx) ** 2 + ((y - hill.y) / hill.ry) ** 2;
        if (q < 1) elevation = Math.max(elevation, hill.height * Math.pow(1 - q, 1.5));
      }
      return elevation;
    }

    paintGround(ctx) {
      const palette = this.palette;
      const STEP = 2;   // world units per ground pixel
      const gw = (WORLD_W + MARGIN * 2) / STEP, gh = (WORLD_H + MARGIN * 2) / STEP;
      const seed = this.palette.seed;
      const broad = noiseField(seed), fine = noiseField(seed + 9);
      const height = new Float32Array(gw * gh), tone = new Float32Array(gw * gh), grain = new Float32Array(gw * gh);
      for (let j = 0; j < gh; j++) {
        const y = j * STEP - MARGIN;
        for (let i = 0; i < gw; i++) {
          const x = i * STEP - MARGIN, k = j * gw + i;
          const n = broad(x / 210, y / 210), d = fine(x / 34, y / 34);
          tone[k] = n; grain[k] = d;
          height[k] = this.elevationAt(x, y) + n * 26 + d * 3.2;
        }
      }
      const image = ctx.createImageData(gw, gh), data = image.data;
      const base = hex(palette.ground[0]), lush = hex(palette.ground[1]), dry = hex(palette.ground[2]);
      const far = hex(palette.far), snow = palette.snow ? hex(palette.snow) : null;
      for (let j = 0; j < gh; j++) {
        const y = j * STEP - MARGIN;
        for (let i = 0; i < gw; i++) {
          const x = i * STEP - MARGIN, k = j * gw + i;
          const left = height[j * gw + Math.max(0, i - 1)], right = height[j * gw + Math.min(gw - 1, i + 1)];
          const up = height[Math.max(0, j - 1) * gw + i], down = height[Math.min(gh - 1, j + 1) * gw + i];
          const dx = (right - left) / (STEP * 2), dy = (down - up) / (STEP * 2);
          // Light from the north-west.
          const light = 1 + clamp((dx * .62 + dy * .78) * .95, -.34, .3);
          const elevation = height[k] - tone[k] * 26 - grain[k] * 3.2;
          let color = blend(base, lush, smooth(tone[k] * 2.2 - .55));
          color = blend(color, dry, clamp(elevation / 110 + (grain[k] - .5) * .5 + (tone[k] > .62 ? .18 : 0), 0, .8));
          if (snow) {
            const cover = smooth((broad(x / 95 + 40, y / 95 + 17) - .4) * 3.2) * .62 + smooth(elevation / 95) * .22 + (dy < -.05 ? .1 : 0);
            color = blend(color, snow, clamp(cover, 0, .85));
          }
          let k2 = light * (.94 + grain[k] * .12);
          // Contour lines: a fixed width on slopes, absent on flat ground.
          if (elevation > 4) {
            const slope = Math.hypot(dx, dy) + 1e-4, band = elevation / 12;
            if ((band - Math.floor(band)) * 12 / slope < 1.6) k2 *= .9;
          }
          const outside = Math.max(0, -x, x - WORLD_W, -y, y - WORLD_H);
          if (outside > 0) color = blend(shade(color, .88), far, smooth(outside / MARGIN));
          data[k * 4] = clamp(color[0] * k2, 0, 255);
          data[k * 4 + 1] = clamp(color[1] * k2, 0, 255);
          data[k * 4 + 2] = clamp(color[2] * k2, 0, 255);
          data[k * 4 + 3] = 255;
        }
      }
      const ground = document.createElement('canvas');
      ground.width = gw; ground.height = gh;
      ground.getContext('2d').putImageData(image, 0, 0);
      ctx.imageSmoothingEnabled = true;
      ctx.drawImage(ground, -MARGIN, -MARGIN, WORLD_W + MARGIN * 2, WORLD_H + MARGIN * 2);
    }

    drawTerrain() {
      this.terrainDirty = false;
      const ctx = this.mapCanvas.getContext('2d');
      const palette = this.palette, variant = this.terrainVariant;
      const frost = variant === 'austerlitz';
      const terrain = this.terrain || { hills: [], forests: [], waters: [], fords: [], muds: [], roads: [], villages: [], camps: [] };
      const rng = random(frost ? 610 : palette.seed);
      const sample = (x, y) => terrain.sample ? terrain.sample(clamp(x, 1, WORLD_W - 1), clamp(y, 1, WORLD_H - 1)) : { type: 'plain', elevation: 0 };
      ctx.setTransform(MAP_SCALE, 0, 0, MAP_SCALE, MARGIN * MAP_SCALE, MARGIN * MAP_SCALE);
      this.paintGround(ctx);

      // Field parcels share corners, like enclosed farmland seen from above.
      const cols = 9, rows = 6, corners = [];
      for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) {
        corners.push({ x: i * WORLD_W / cols + (rng() - .5) * 90, y: j * WORLD_H / rows + (rng() - .5) * 90 });
      }
      const fieldColors = palette.fields.map(hex), hedge = hex(palette.hedge);
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
        const quad = [corners[j * (cols + 1) + i], corners[j * (cols + 1) + i + 1], corners[(j + 1) * (cols + 1) + i + 1], corners[(j + 1) * (cols + 1) + i]];
        const cx = quad.reduce((n, p) => n + p.x, 0) / 4, cy = quad.reduce((n, p) => n + p.y, 0) / 4;
        const here = sample(cx, cy), keep = rng(), color = fieldColors[Math.floor(rng() * fieldColors.length)], rowAngle = rng();
        if (keep < (variant === 'cannae' ? .22 : .38) || here.type === 'water' || here.type === 'forest' || here.type === 'village' ||
          here.type === 'mud' || here.elevation > 34 || quad.some(p => sample(p.x, p.y).type === 'water')) continue;
        const inset = quad.map(p => ({ x: p.x + (cx - p.x) * .035, y: p.y + (cy - p.y) * .035 }));
        const trace = () => { ctx.beginPath(); inset.forEach((p, n) => n ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); };
        ctx.save();
        trace(); ctx.fillStyle = rgba(color, frost ? .3 : .42); ctx.fill();
        ctx.clip();
        const angle = Math.atan2(quad[1].y - quad[0].y, quad[1].x - quad[0].x) + (rowAngle > .5 ? Math.PI / 2 : 0);
        ctx.translate(cx, cy); ctx.rotate(angle);
        ctx.strokeStyle = rgba(shade(color, .62), .16); ctx.lineWidth = 1.1;
        for (let stripe = -190; stripe < 190; stripe += 5.5) { ctx.beginPath(); ctx.moveTo(-230, stripe); ctx.lineTo(230, stripe); ctx.stroke(); }
        ctx.restore();
        trace();
        if (variant === 'hastings') {
          ctx.strokeStyle = rgba(hedge, .6); ctx.lineWidth = 3.4; ctx.lineJoin = 'round'; ctx.stroke();
          ctx.strokeStyle = rgba(shade(hedge, 1.5), .35); ctx.lineWidth = 1.2; ctx.setLineDash([2, 5]); ctx.stroke(); ctx.setLineDash([]);
        } else {
          ctx.strokeStyle = rgba(hedge, frost ? .22 : .28); ctx.lineWidth = 1.3; ctx.stroke();
        }
      }

      // Fine grass and stubble.
      for (let i = 0; i < 26000; i++) {
        const x = rng() * WORLD_W, y = rng() * WORLD_H;
        ctx.strokeStyle = rng() > .6 ? 'rgba(244,236,190,.16)' : 'rgba(40,52,24,.13)';
        ctx.lineWidth = .4 + rng() * .5;
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + .6 + rng() * 1.8, y - 1 - rng() * 2.5); ctx.stroke();
      }

      for (const mud of terrain.muds) {
        ctx.save(); ctx.translate(mud.x, mud.y); ctx.scale(mud.rx, mud.ry);
        const wet = ctx.createRadialGradient(0, 0, .1, 0, 0, 1);
        wet.addColorStop(0, 'rgba(70,60,38,.46)'); wet.addColorStop(.72, 'rgba(84,72,44,.3)'); wet.addColorStop(1, 'rgba(84,72,44,0)');
        ctx.fillStyle = wet; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        for (let n = 0; n < 190; n++) {
          const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * .92;
          const x = mud.x + Math.cos(a) * mud.rx * r, y = mud.y + Math.sin(a) * mud.ry * r;
          if (n % 5 === 0) {
            ctx.fillStyle = frost ? 'rgba(196,208,206,.42)' : 'rgba(92,112,104,.4)';
            ctx.beginPath(); ctx.ellipse(x, y, 3 + rng() * 7, 1.5 + rng() * 3, rng(), 0, Math.PI * 2); ctx.fill();
          } else {
            ctx.strokeStyle = 'rgba(52,48,30,.3)'; ctx.lineWidth = .9;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 3 + rng() * 7, y - 1); ctx.stroke();
            if (n % 3 === 0) { ctx.strokeStyle = 'rgba(96,110,60,.5)'; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 1, y - 4 - rng() * 3); ctx.stroke(); }
          }
        }
      }

      // Tracks worn into the ground.
      const bank = hex(palette.bank);
      for (const road of (terrain.roads || [])) {
        const trace = () => {
          ctx.beginPath(); ctx.moveTo(road[0].x, road[0].y);
          for (let i = 1; i < road.length - 1; i++) ctx.quadraticCurveTo(road[i].x, road[i].y, (road[i].x + road[i + 1].x) / 2, (road[i].y + road[i + 1].y) / 2);
          ctx.lineTo(road[road.length - 1].x, road[road.length - 1].y);
        };
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        trace(); ctx.strokeStyle = rgba(shade(bank, .6), .22); ctx.lineWidth = 13; ctx.stroke();
        trace(); ctx.strokeStyle = rgba(shade(bank, 1.08), .7); ctx.lineWidth = 7.5; ctx.stroke();
        trace(); ctx.strokeStyle = rgba(shade(bank, .7), .3); ctx.lineWidth = 3.4; ctx.setLineDash([9, 6, 3, 7]); ctx.stroke(); ctx.setLineDash([]);
        trace(); ctx.strokeStyle = rgba(shade(bank, 1.2), .55); ctx.lineWidth = 2; ctx.stroke();
      }

      const deep = hex(palette.water[0]), shallow = hex(palette.water[1]);
      const waterPath = water => {
        ctx.beginPath();
        if (water.kind === 'pond') { ctx.ellipse(water.x, water.y, water.rx, water.ry, 0, 0, Math.PI * 2); return; }
        // Carry the river past the edge of the field so it never ends in mid-air.
        const points = water.points, first = points[0], second = points[1], last = points[points.length - 1], before = points[points.length - 2];
        const extend = (p, q) => { const d = Math.hypot(p.x - q.x, p.y - q.y) || 1; return { x: p.x + (p.x - q.x) / d * (MARGIN + 60), y: p.y + (p.y - q.y) / d * (MARGIN + 60) }; };
        const start = extend(first, second), end = extend(last, before);
        ctx.moveTo(start.x, start.y);
        points.forEach(p => ctx.lineTo(p.x, p.y));
        ctx.lineTo(end.x, end.y);
      };
      for (const water of terrain.waters) {
        ctx.save(); ctx.lineJoin = 'round'; ctx.lineCap = 'round';
        if (water.kind === 'pond') {
          waterPath(water); ctx.strokeStyle = rgba(shade(bank, .55), .4); ctx.lineWidth = 16; ctx.stroke();
          waterPath(water); ctx.strokeStyle = rgba(bank, .9); ctx.lineWidth = 7; ctx.stroke();
          waterPath(water); ctx.fillStyle = rgba(deep, 1); ctx.fill();
          waterPath(water); ctx.clip();
          const sheen = ctx.createLinearGradient(water.x - water.rx, water.y - water.ry, water.x + water.rx, water.y + water.ry);
          sheen.addColorStop(0, rgba(shallow, .95)); sheen.addColorStop(.55, rgba(blend(deep, shallow, .5), .9)); sheen.addColorStop(1, rgba(deep, .9));
          ctx.fillStyle = sheen; ctx.fillRect(water.x - water.rx, water.y - water.ry, water.rx * 2, water.ry * 2);
          for (let i = 0; i < 46; i++) {
            const x = water.x + (rng() - .5) * water.rx * 2, y = water.y + (rng() - .5) * water.ry * 2;
            ctx.strokeStyle = frost ? 'rgba(240,246,240,.5)' : 'rgba(225,240,236,.3)'; ctx.lineWidth = .8;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 10 + rng() * 24, y - 5 - rng() * 10); ctx.lineTo(x + 31, y - 7); ctx.stroke();
          }
        } else {
          waterPath(water); ctx.strokeStyle = rgba(shade(bank, .5), .32); ctx.lineWidth = water.width + 22; ctx.stroke();
          waterPath(water); ctx.strokeStyle = rgba(bank, .95); ctx.lineWidth = water.width + 10; ctx.stroke();
          waterPath(water); ctx.strokeStyle = rgba(shade(deep, .82), 1); ctx.lineWidth = water.width + 1; ctx.stroke();
          waterPath(water); ctx.strokeStyle = rgba(deep, 1); ctx.lineWidth = water.width * .86; ctx.stroke();
          waterPath(water); ctx.strokeStyle = rgba(shallow, .5); ctx.lineWidth = water.width * .42; ctx.stroke();
          // Exactly the passable circular ford / water intersection.
          for (const ford of terrain.fords) {
            ctx.save(); ctx.beginPath(); ctx.arc(ford.x, ford.y, ford.r, 0, Math.PI * 2); ctx.clip();
            waterPath(water); ctx.strokeStyle = rgba(blend(shallow, bank, .55), 1); ctx.lineWidth = water.width; ctx.stroke();
            for (let i = 0; i < 90; i++) {
              const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * ford.r;
              ctx.fillStyle = rng() > .5 ? 'rgba(232,226,196,.6)' : 'rgba(92,96,84,.45)';
              ctx.beginPath(); ctx.ellipse(ford.x + Math.cos(a) * r, ford.y + Math.sin(a) * r, 1.2 + rng() * 2.6, 1 + rng() * 1.6, rng() * 3, 0, Math.PI * 2); ctx.fill();
            }
            ctx.restore();
          }
          // Current: short light strokes that follow the channel.
          ctx.lineWidth = .9;
          for (let i = 0; i < 260; i++) {
            const index = Math.floor(rng() * (water.points.length - 1));
            const a = water.points[index], b = water.points[index + 1], t = rng();
            const length = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
            const side = (rng() - .5) * water.width * .7;
            const x = a.x + (b.x - a.x) * t - uy * side, y = a.y + (b.y - a.y) * t + ux * side, run = 5 + rng() * 10;
            ctx.strokeStyle = `rgba(226,242,238,${.14 + rng() * .22})`;
            ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + ux * run, y + uy * run); ctx.stroke();
          }
        }
        ctx.restore();
      }

      // Farmsteads and villages give cover; army camps are landmarks only.
      const roof = hex(palette.roof[0]), roofShade = hex(palette.roof[1]);
      const house = (x, y, w, h, angle, tower) => {
        ctx.save(); ctx.translate(x, y); ctx.rotate(angle);
        ctx.fillStyle = 'rgba(24,26,16,.34)'; ctx.fillRect(-w / 2 + 2.5, -h / 2 + 3, w, h);
        ctx.fillStyle = rgba(roofShade, 1); ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = rgba(roof, 1); ctx.fillRect(-w / 2, -h / 2, w, h / 2);
        if (frost) { ctx.fillStyle = 'rgba(238,240,232,.55)'; ctx.fillRect(-w / 2, -h / 2, w, h * .32); }
        ctx.strokeStyle = 'rgba(40,30,18,.55)'; ctx.lineWidth = .7; ctx.strokeRect(-w / 2, -h / 2, w, h);
        ctx.beginPath(); ctx.moveTo(-w / 2, 0); ctx.lineTo(w / 2, 0); ctx.stroke();
        if (tower) { ctx.fillStyle = '#d8d2bd'; ctx.fillRect(w / 2 - 1, -4, 8, 8); ctx.strokeRect(w / 2 - 1, -4, 8, 8); ctx.fillStyle = rgba(roofShade, 1); ctx.fillRect(w / 2 + 1, -2, 4, 4); }
        ctx.restore();
      };
      for (const village of (terrain.villages || [])) {
        ctx.fillStyle = rgba(shade(bank, .9), .5);
        ctx.beginPath(); ctx.arc(village.x, village.y, village.r * .96, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = rgba(hedge, .65); ctx.lineWidth = 2.6; ctx.setLineDash([14, 3]);
        ctx.beginPath(); ctx.arc(village.x, village.y, village.r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        const count = Math.round(village.r / 3.6);
        for (let i = 0; i < count; i++) {
          const a = i / count * Math.PI * 2 + rng() * .5, r = village.r * (i % 3 === 0 ? .3 : .68) * (.8 + rng() * .3);
          house(village.x + Math.cos(a) * r, village.y + Math.sin(a) * r, 11 + rng() * 7, 7 + rng() * 3, a + Math.PI / 2 + (rng() - .5) * .5, false);
        }
        if (frost) house(village.x, village.y, 20, 10, rng() * .6, true);
      }
      for (const camp of (terrain.camps || [])) {
        const tint = hex(this.teamColors[(camp.team === 1 ? 1 : 0) ^ this.side].main);
        ctx.fillStyle = rgba(shade(bank, .85), .45);
        ctx.beginPath(); ctx.ellipse(camp.x, camp.y, 86, 34, 0, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(70,52,30,.6)'; ctx.lineWidth = 1.6; ctx.setLineDash([3, 2.4]);
        ctx.beginPath(); ctx.ellipse(camp.x, camp.y, 86, 34, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        for (let row = -1; row <= 1; row++) for (let col = -5; col <= 5; col++) {
          if (Math.abs(col) === 5 && row !== 0) continue;
          const x = camp.x + col * 13.5 + (rng() - .5) * 3, y = camp.y + row * 15 + (rng() - .5) * 3;
          ctx.fillStyle = 'rgba(24,26,16,.3)'; ctx.fillRect(x - 3, y - 2, 9, 7);
          ctx.fillStyle = '#e9e1c8'; ctx.fillRect(x - 4.5, y - 3.5, 9, 7);
          ctx.fillStyle = '#c8bd9d'; ctx.fillRect(x - 4.5, y, 9, 3.5);
          ctx.strokeStyle = 'rgba(60,50,32,.5)'; ctx.lineWidth = .5; ctx.strokeRect(x - 4.5, y - 3.5, 9, 7);
        }
        ctx.strokeStyle = '#3a3122'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(camp.x, camp.y - 2); ctx.lineTo(camp.x, camp.y - 20); ctx.stroke();
        ctx.fillStyle = rgba(tint, 1); ctx.beginPath(); ctx.moveTo(camp.x, camp.y - 20); ctx.lineTo(camp.x + 13, camp.y - 16.5); ctx.lineTo(camp.x, camp.y - 13); ctx.closePath(); ctx.fill();
      }

      // Woodland: a shaded floor, then individual crowns lit from the north-west.
      const treeColors = palette.trees.map(hex);
      const tree = (x, y, r, color) => {
        ctx.fillStyle = 'rgba(18,28,14,.3)';
        ctx.beginPath(); ctx.ellipse(x + r * .55, y + r * .7, r * 1.08, r * .8, .5, 0, Math.PI * 2); ctx.fill();
        const canopy = ctx.createRadialGradient(x - r * .35, y - r * .4, r * .08, x, y, r);
        canopy.addColorStop(0, rgba(shade(color, 1.42), 1)); canopy.addColorStop(.5, rgba(color, 1)); canopy.addColorStop(1, rgba(shade(color, .58), 1));
        ctx.fillStyle = canopy; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
        if (frost) { ctx.fillStyle = 'rgba(232,238,230,.5)'; ctx.beginPath(); ctx.ellipse(x - r * .22, y - r * .32, r * .56, r * .3, -.3, 0, Math.PI * 2); ctx.fill(); }
      };
      for (const forest of terrain.forests) {
        ctx.save(); ctx.translate(forest.x, forest.y); ctx.scale(forest.rx, forest.ry);
        const floor = ctx.createRadialGradient(0, 0, .2, 0, 0, 1.08);
        floor.addColorStop(0, 'rgba(34,48,24,.5)'); floor.addColorStop(.8, 'rgba(38,52,26,.36)'); floor.addColorStop(1, 'rgba(38,52,26,0)');
        ctx.fillStyle = floor; ctx.beginPath(); ctx.arc(0, 0, 1.08, 0, Math.PI * 2); ctx.fill(); ctx.restore();
        const trees = [];
        for (let i = 0; i < Math.round(forest.rx * forest.ry / 36); i++) {
          const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * (.9 + .12 * Math.sin(a * 5 + forest.x));
          trees.push({ x: forest.x + Math.cos(a) * forest.rx * r, y: forest.y + Math.sin(a) * forest.ry * r, r: 4.5 + rng() * 7.5, c: treeColors[Math.floor(rng() * treeColors.length)] });
        }
        trees.sort((a, b) => a.y - b.y);
        for (const t of trees) tree(t.x, t.y, t.r, t.c);
      }
      // Scattered trees and scrub break up the open ground, off the field as well.
      for (let i = 0; i < 300; i++) {
        const x = rng() * (WORLD_W + MARGIN * 2) - MARGIN, y = rng() * (WORLD_H + MARGIN * 2) - MARGIN;
        const inside = x > 0 && y > 0 && x < WORLD_W && y < WORLD_H, here = inside ? sample(x, y) : { type: 'plain' };
        const r = 2.6 + rng() * 4.6, color = treeColors[Math.floor(rng() * treeColors.length)];
        if (here.type !== 'plain' && here.type !== 'hill') continue;
        if (inside && rng() < .5) continue;
        tree(x, y, inside ? r : r * 1.5, inside ? color : shade(color, .86));
      }

      // Names.
      for (const hill of terrain.hills) if (hill.height > 40) this.mapLabel(ctx, hill.name.toUpperCase(), hill.x, hill.y - hill.ry * .7, 15, .62);
      for (const water of terrain.waters) if (water.kind === 'pond') this.mapLabel(ctx, water.name.toUpperCase(), water.x, water.y + 4, 11, .6);
      for (const ford of terrain.fords) this.mapLabel(ctx, 'FORD', ford.x + ford.r + 24, ford.y - 14, 9, .62);
      for (const village of (terrain.villages || [])) this.mapLabel(ctx, village.name.toUpperCase(), village.x, village.y - village.r - 8, 10, .68);
      for (const camp of (terrain.camps || [])) this.mapLabel(ctx, camp.name.toUpperCase(), camp.x, camp.y + (camp.y < 600 ? 52 : -44), 10, .6);
      if (palette.label) this.mapLabel(ctx, palette.label[0], palette.label[1], palette.label[2], 16, .5);

      // The playable field ends at a faint surveyed line.
      ctx.strokeStyle = 'rgba(30,34,22,.4)'; ctx.lineWidth = 1.4; ctx.setLineDash([10, 7]);
      ctx.strokeRect(0, 0, WORLD_W, WORLD_H); ctx.setLineDash([]);
      const vignette = ctx.createRadialGradient(900, 600, 500, 900, 600, 1500);
      vignette.addColorStop(0, 'rgba(20,26,16,0)'); vignette.addColorStop(1, 'rgba(20,26,16,.17)');
      ctx.fillStyle = vignette; ctx.fillRect(-MARGIN, -MARGIN, WORLD_W + MARGIN * 2, WORLD_H + MARGIN * 2);

      const mini = this.miniCanvas.getContext('2d');
      mini.drawImage(this.mapCanvas, MARGIN * MAP_SCALE, MARGIN * MAP_SCALE, WORLD_W * MAP_SCALE, WORLD_H * MAP_SCALE, 0, 0, this.miniCanvas.width, this.miniCanvas.height);
      this.buildSky();
    }

    mapLabel(ctx, text, x, y, size, opacity) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = `600 ${size}px Georgia, "Times New Roman", serif`;
      if ('letterSpacing' in ctx) ctx.letterSpacing = '3px';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = `rgba(244,238,214,${opacity * .55})`; ctx.lineWidth = 3;
      ctx.strokeText(text, x, y);
      ctx.fillStyle = `rgba(44,46,30,${opacity})`;
      ctx.fillText(text, x, y);
      ctx.restore();
    }

    // Soft tileable blobs: dark for cloud shadow, pale for fog.
    buildSky() {
      if (this.cloudTile) return;
      const make = color => {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
        const ctx = canvas.getContext('2d'), rng = random(77);
        for (let i = 0; i < 26; i++) {
          const x = rng() * 512, y = rng() * 512, r = 50 + rng() * 105, strength = .25 + rng() * .45;
          for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) {
            if (x + ox + r < 0 || x + ox - r > 512 || y + oy + r < 0 || y + oy - r > 512) continue;
            const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
            g.addColorStop(0, `rgba(${color},${strength})`); g.addColorStop(1, `rgba(${color},0)`);
            ctx.fillStyle = g; ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
          }
        }
        return canvas;
      };
      this.cloudTile = make('18,24,34');
      this.fogTile = make('232,236,234');
    }

    // ---- Frame ------------------------------------------------------------

    render(formations, selectedIds, opts) {
      opts = opts || {};
      selectedIds = selectedIds || new Set();
      if (this.terrainDirty) this.drawTerrain();
      if (!this.batches.size && formations.length) this.setFormations(formations);
      const time = opts.time || 0, step = time - this.lastRenderTime;
      this.rewound = step < 0 || step > 1.5;
      this.simStep = this.rewound ? 0 : step;
      const scale = this.scale;
      const ctx = this.terrainContext;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.fillStyle = this.palette.far;
      ctx.fillRect(0, 0, this.width, this.height);
      ctx.setTransform(scale * this.dpr, 0, 0, scale * this.dpr,
        (this.width / 2 - this.view.cx * scale) * this.dpr,
        (this.height / 2 - this.view.cy * scale) * this.dpr);
      ctx.drawImage(this.mapCanvas, -MARGIN, -MARGIN, WORLD_W + MARGIN * 2, WORLD_H + MARGIN * 2);
      this.updateScars(formations, time, opts.effects || []);
      ctx.drawImage(this.scarCanvas, 0, 0, WORLD_W, WORLD_H);
      const bounds = this.viewBounds();
      if (scale > 2.2) this.drawGrain(ctx, bounds, smooth((scale - 2.2) / 3.5));
      // Drifting cloud shadow.
      const T = 1500, ox = (time * 10) % T, oy = (time * 4) % T;
      ctx.globalAlpha = this.palette.clouds;
      for (let x = Math.floor((bounds.x - ox) / T) * T + ox; x < bounds.x + bounds.w; x += T) {
        for (let y = Math.floor((bounds.y - oy) / T) * T + oy; y < bounds.y + bounds.h; y += T) ctx.drawImage(this.cloudTile, x, y, T, T);
      }
      ctx.globalAlpha = 1;
      // Each formation darkens the ground it stands on; less so up close.
      const ground = clamp(1.5 / scale, .3, 1);
      for (const f of formations) {
        if (!(f.count > 0) || f.fled || f.away || f.status === 'routing') continue;
        const w = f.width || 100, d = f.depth || 60;
        ctx.save(); ctx.translate(f.x, f.y); ctx.rotate((f.angle || 0) + Math.PI / 2);
        ctx.fillStyle = `rgba(14,16,8,${.08 * ground})`; roundedRect(ctx, -w / 2 - 3, -d / 2 - 3, w + 6, d + 6, 5); ctx.fill();
        ctx.fillStyle = `rgba(14,16,8,${.08 * ground})`; roundedRect(ctx, -w / 2 - .5, -d / 2 - .5, w + 1, d + 1, 3); ctx.fill();
        ctx.restore();
      }
      this.contacts = this.contactLines(formations);
      if (this.gl && !this.contextLost) this.drawGL(formations, opts);
      else if (this.troopContext) this.drawCanvasTroops(formations);
      this.drawOverlay(formations, selectedIds, opts);
    }

    // Close views add grain so enlarged ground does not turn to mush.
    drawGrain(ctx, bounds, strength) {
      if (!this.grainTile) {
        const tile = this.grainTile = document.createElement('canvas'); tile.width = tile.height = 160;
        const g = tile.getContext('2d'), rng = random(31);
        for (let i = 0; i < 1500; i++) {
          g.fillStyle = rng() > .5 ? `rgba(255,250,220,${.05 + rng() * .14})` : `rgba(26,32,14,${.06 + rng() * .16})`;
          const x = rng() * 160, y = rng() * 160;
          if (i % 4 === 0) g.fillRect(x, y, 1, 3 + rng() * 4); else g.fillRect(x, y, 1 + rng() * 2, 1 + rng() * 2);
        }
      }
      if (!this.grainPattern) this.grainPattern = ctx.createPattern(this.grainTile, 'repeat');
      if (!this.grainPattern) return;
      const k = .14;   // world units per grain pixel
      ctx.save(); ctx.scale(k, k); ctx.globalAlpha = strength;
      ctx.fillStyle = this.grainPattern;
      const x0 = Math.max(0, bounds.x), y0 = Math.max(0, bounds.y);
      const x1 = Math.min(WORLD_W, bounds.x + bounds.w), y1 = Math.min(WORLD_H, bounds.y + bounds.h);
      if (x1 > x0 && y1 > y0) ctx.fillRect(x0 / k, y0 / k, (x1 - x0) / k, (y1 - y0) / k);
      ctx.restore();
    }

    // Where two enemy formations overlap, both stop at a shared line through the middle of the overlap.
    // Returns id -> up to three lines, each [nx, ny, distance from the formation's centre].
    contactLines(formations) {
      const lines = new Map(), boxes = [];
      for (const f of formations) {
        if (!(f.count > 0) || f.fled || f.away || f.status === 'routing' || f.status === 'routed' || f.status === 'defeated') continue;
        const a = f.angle || 0, c = Math.cos(a), s = Math.sin(a);
        boxes.push({f, x: f.x, y: f.y, axes: [[c, s, (f.depth || 60) / 2], [-s, c, (f.width || 100) / 2]]});
      }
      const radius = (b, nx, ny) => Math.abs(nx * b.axes[0][0] + ny * b.axes[0][1]) * b.axes[0][2] + Math.abs(nx * b.axes[1][0] + ny * b.axes[1][1]) * b.axes[1][2];
      const add = (id, line) => { const list = lines.get(id); if (list) list.push(line); else lines.set(id, [line]); };
      for (let i = 0; i < boxes.length; i++) {
        for (let j = i + 1; j < boxes.length; j++) {
          const a = boxes[i], b = boxes[j];
          if (a.f.team === b.f.team) continue;
          const dx = b.x - a.x, dy = b.y - a.y;
          let best = null;
          for (const axis of [a.axes[0], a.axes[1], b.axes[0], b.axes[1]]) {
            const along = dx * axis[0] + dy * axis[1], ra = radius(a, axis[0], axis[1]), rb = radius(b, axis[0], axis[1]);
            const overlap = ra + rb - Math.abs(along);
            if (overlap <= -CONTACT_GAP) { best = null; break; }
            if (!best || overlap < best.overlap) best = {overlap, sign: along < 0 ? -1 : 1, nx: axis[0], ny: axis[1], ra, rb};
          }
          if (!best) continue;
          const nx = best.nx * best.sign, ny = best.ny * best.sign;
          add(a.f.id, [nx, ny, best.ra - best.overlap / 2, best.overlap]);
          add(b.f.id, [-nx, -ny, best.rb - best.overlap / 2, best.overlap]);
        }
      }
      for (const list of lines.values()) if (list.length > 3) { list.sort((p, q) => q[3] - p[3]); list.length = 3; }
      return lines;
    }

    drawGL(formations, opts) {
      const gl = this.gl;
      const u = this.uniforms;
      const scale = this.scale * this.dpr;
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(this.program);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
      gl.enableVertexAttribArray(this.offsetLocation);
      gl.vertexAttribPointer(this.offsetLocation, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(u.camera, this.view.cx, this.view.cy);
      gl.uniform2f(u.resolution, this.troopCanvas.width, this.troopCanvas.height);
      gl.uniform1f(u.scale, scale);
      gl.uniform1f(u.time, (opts.time || 0) % 600);
      const follow = 1 - Math.exp(-this.simStep * 2.6), ease = Math.min(1, this.simStep * 3.5);
      let drawn = 0;
      for (const f of formations) {
        const batch = this.batches.get(f.id);
        if (!batch) continue;
        const count = clamp(Math.floor(f.count || 0), 0, batch.initial);
        if (!count || f.fled || f.away) continue;
        const width = f.width || 100;
        const depth = f.depth || 60;
        const routing = f.status === 'routing' || f.status === 'routed';
        // Engine angles describe facing direction; the frontage is perpendicular.
        const angle = (f.angle || 0) + Math.PI / 2;
        let trail = batch.trail;
        if (!trail || this.rewound || Math.hypot(trail.x - f.x, trail.y - f.y) > 150) {
          trail = batch.trail = { x: f.x, y: f.y, angle, engaged: f.engaged ? 1 : 0, foeX: 0, foeY: -1 };
        } else {
          trail.x += (f.x - trail.x) * follow;
          trail.y += (f.y - trail.y) * follow;
          trail.angle += Math.atan2(Math.sin(angle - trail.angle), Math.cos(angle - trail.angle)) * follow;
          trail.engaged += ((f.engaged ? 1 : 0) - trail.engaged) * ease;
        }
        let reach = depth / 2;
        if (f.foeAngle != null) {
          trail.foeX = Math.cos(f.foeAngle); trail.foeY = Math.sin(f.foeAngle);
          const turn = f.foeAngle - (f.angle || 0);
          reach = Math.abs(Math.cos(turn)) * depth / 2 + Math.abs(Math.sin(turn)) * width / 2;
        }
        const touching = this.contacts && this.contacts.get(f.id);
        if (touching) {
          const packed = this.contactBuffer || (this.contactBuffer = new Float32Array(9));
          packed.set(NO_CONTACT);
          touching.forEach((line, i) => { packed[i * 3] = line[0]; packed[i * 3 + 1] = line[1]; packed[i * 3 + 2] = line[2]; });
          gl.uniform3fv(u.contact, packed);
        } else gl.uniform3fv(u.contact, NO_CONTACT);
        gl.uniform2f(u.position, f.x, f.y);
        gl.uniform2f(u.extent, width, depth);
        gl.uniform2f(u.rotation, Math.cos(angle), Math.sin(angle));
        gl.uniform2f(u.trailPosition, trail.x, trail.y);
        gl.uniform2f(u.trailRotation, Math.cos(trail.angle), Math.sin(trail.angle));
        gl.uniform2f(u.foe, trail.foeX, trail.foeY);
        gl.uniform1f(u.reach, reach);
        gl.uniform1f(u.engaged, routing ? 0 : trail.engaged);
        const team = this.teamColors[f.team === 1 ? 1 : 0];
        const fade = (routing ? .82 : 1) * (1 - (f.fatigue || 0) * .0012);
        gl.uniform3f(u.color, team.gl[0] * fade, team.gl[1] * fade, team.gl[2] * fade);
        gl.uniform3f(u.trim, team.glTrim[0] * fade, team.glTrim[1] * fade, team.glTrim[2] * fade);
        const kind = this.soldierKind(f);
        const spacing = Math.sqrt(width * depth / Math.max(1, batch.initial));
        const bead = spacing * scale * (kind === 1 ? 1.05 : .9), detailed = bead / this.dpr >= 5;
        // A drawn figure has clear space round it, so it is scaled up to stand shoulder to shoulder.
        const pointSize = clamp(bead * (detailed ? 1.6 : 1), 1.25 * this.dpr, Math.min(52 * this.dpr, this.maxPointSize));
        gl.uniform1f(u.size, pointSize);
        gl.uniform1f(u.spacing, spacing);
        gl.uniform1f(u.kind, kind);
        gl.uniform1f(u.detail, detailed ? 1 : clamp((pointSize / this.dpr - 2.2) / 5.6, 0, .49));
        gl.uniform1f(u.disorder, clamp(1 - (f.cohesion == null ? 100 : f.cohesion) / 100, 0, 1) * .6);
        gl.uniform1f(u.rout, routing ? 1 : 0);
        gl.uniform1f(u.seed, (Number(f.id) || 0) * .37);
        gl.uniform1f(u.alpha, routing ? .86 : 1);
        gl.uniform1f(u.moving, !opts.paused && (routing || f.status === 'moving' || f.status === 'charging') ? 1 : 0);
        gl.drawArrays(gl.POINTS, batch.start, count);
        drawn += count;
      }
      this.stats.drawnSoldiers = drawn;
    }

    soldierKind(f) {
      if (f.type === 'artillery') return 5; // Each point is a crew member.
      if (f.type === 'cavalry') return 1;
      if (f.weapon === 'musket' || f.type === 'musketeers' || f.type === 'musket') return 3;
      if (f.type === 'archers' || f.type === 'archer') return 2;
      return 0;
    }

    soldierSprite(kind, team) {
      const key = kind + ':' + team;
      if (this.spriteCache.has(key)) return this.spriteCache.get(key);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const ctx = canvas.getContext('2d');
      ctx.translate(32, 32); ctx.scale(28, 28);
      const oval = (x, y, rx, ry, color) => {
        ctx.fillStyle = color; ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
      };
      const colors = this.teamColors[team === 1 ? 1 : 0];
      oval(.1, .16, .43, .61, 'rgba(24,28,18,.26)');
      if (kind === 4) {
        ctx.fillStyle = '#58482e'; ctx.fillRect(-.29, -.2, .58, .7);
        oval(-.39, .04, .12, .35, '#303329'); oval(.39, .04, .12, .35, '#303329');
        ctx.fillStyle = '#404639'; ctx.fillRect(-.13, -.82, .26, 1.1);
        ctx.fillStyle = '#94937a'; ctx.fillRect(-.09, -.78, .045, .82);
        ctx.fillStyle = '#282c23'; ctx.fillRect(-.14, -.83, .28, .09);
      } else {
        if (kind === 1) {
          oval(0, .12, .31, .56, '#685137');
          oval(0, -.5, .15, .26, '#4f402e');
          ctx.fillStyle = '#45382b'; ctx.fillRect(-.36, -.09, .10, .54); ctx.fillRect(.26, -.09, .10, .54);
          oval(0, .09, .23, .23, colors.main);
        } else {
          oval(-.11, .49, .085, .16, '#333528'); oval(.11, .49, .085, .16, '#333528');
          oval(0, .12, .22, .34, colors.main);
        }
        ctx.strokeStyle = '#665438'; ctx.lineWidth = .047; ctx.lineCap = 'round';
        if (kind === 2) {
          ctx.beginPath(); ctx.ellipse(.12, -.05, .32, .58, 0, -Math.PI / 2, Math.PI / 2); ctx.stroke();
          ctx.lineWidth = .017; ctx.beginPath(); ctx.moveTo(.12, -.63); ctx.lineTo(.12, .53); ctx.stroke();
        } else if (kind < 2 || kind === 3) {
          ctx.beginPath(); ctx.moveTo(.3, .58); ctx.lineTo(.3, -.89); ctx.stroke();
          ctx.strokeStyle = '#b6b49a'; ctx.lineWidth = .035;
          ctx.beginPath(); ctx.moveTo(.3, -.59); ctx.lineTo(.3, -.9); ctx.stroke();
        }
        if (kind < 2) {
          oval(-.23, .06, .20, .27, colors.trim);
          ctx.strokeStyle = '#a28d5b'; ctx.lineWidth = .036; ctx.beginPath(); ctx.ellipse(-.23, .06, .20, .27, 0, 0, Math.PI * 2); ctx.stroke();
          oval(-.23, .02, .056, .072, '#c0ac78');
        }
        oval(0, kind === 1 ? -.14 : -.21, kind === 1 ? .15 : .18, .16, kind >= 3 ? '#30372d' : '#9d987c');
        oval(-.048, kind === 1 ? -.18 : -.26, .074, .046, kind >= 3 ? '#596451' : '#d0c4a1');
      }
      this.spriteCache.set(key, canvas);
      return canvas;
    }

    // Marks stay where things happened; they never move with a regiment.
    updateScars(formations, time, effects) {
      const ctx = this.scarCanvas.getContext('2d');
      if (time < this.lastRenderTime) {
        ctx.clearRect(0, 0, WORLD_W, WORLD_H);
        this.previousCounts.clear();
        this.stamped.clear();
      }
      for (const f of formations) {
        const previous = this.previousCounts.get(f.id), batch = this.batches.get(f.id);
        if (previous != null && batch && previous > f.count) {
          const angle = (f.angle || 0) + Math.PI / 2, c = Math.cos(angle), s = Math.sin(angle);
          const tint = shade(hex(this.teamColors[f.team === 1 ? 1 : 0].main), .62);
          for (let i = 0; i < Math.min(24, previous - f.count); i++) {
            const index = Math.min(batch.initial - 1, f.count + i);
            const px = batch.points[index * 2] * (f.width || 100), py = batch.points[index * 2 + 1] * (f.depth || 60);
            const x = f.x + px * c - py * s, y = f.y + px * s + py * c;
            ctx.save(); ctx.translate(x, y); ctx.rotate((index * 2.399) % Math.PI);
            ctx.fillStyle = 'rgba(46,26,18,.2)'; ctx.fillRect(-1.9, -1.1, 3.8, 2.2);
            ctx.fillStyle = rgba(tint, .62); ctx.fillRect(-1.4, -.6, 2.8, 1.2);
            ctx.restore();
          }
        }
        this.previousCounts.set(f.id, f.count);
      }
      for (const effect of effects) {
        const age = time - effect.time;
        if (age < 0 || this.stamped.has(effect.id)) continue;
        if (effect.type === 'cannon') {
          const distance = Math.hypot(effect.tx - effect.x, effect.ty - effect.y);
          if (age < clamp(distance / 650, .35, .9)) continue;
          this.stamped.add(effect.id);
          const r = 3.2 + (effect.id % 5) * .5;
          ctx.fillStyle = 'rgba(58,46,28,.42)'; ctx.beginPath(); ctx.ellipse(effect.tx, effect.ty, r * 1.7, r * 1.25, effect.id, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = 'rgba(30,24,16,.5)'; ctx.beginPath(); ctx.ellipse(effect.tx, effect.ty, r, r * .72, effect.id, 0, Math.PI * 2); ctx.fill();
        } else if (effect.type === 'impact') {
          this.stamped.add(effect.id);
          // Trampled ground along the fighting line.
          const along = (effect.a || 0) + Math.PI / 2, span = effect.tw || 40;
          for (let i = 0; i < 3; i++) {
            const r = Math.abs(Math.sin(effect.id * 12.9898 + i * 78.233) * 43758.5453) % 1;
            const o = (r - .5) * span, q = ((r * 7) % 1 - .5) * 10;
            ctx.fillStyle = 'rgba(78,62,36,.03)';
            ctx.beginPath(); ctx.ellipse(effect.tx + Math.cos(along) * o + q, effect.ty + Math.sin(along) * o + q, 5 + r * 5, 2.5 + r * 3, along, 0, Math.PI * 2); ctx.fill();
          }
        }
      }
      if (this.stamped.size > 4000) this.stamped.clear();
      this.lastRenderTime = time;
    }

    drawCanvasTroops(formations) {
      const ctx = this.troopContext;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.clearRect(0, 0, this.width, this.height);
      let drawn = 0;
      for (const f of formations) {
        const batch = this.batches.get(f.id);
        if (!batch) continue;
        const count = clamp(Math.floor(f.count || 0), 0, batch.initial);
        if (!count || f.fled || f.away) continue;
        const width = f.width || 100;
        const depth = f.depth || 60;
        const spacing = Math.sqrt(width * depth / Math.max(1, batch.initial));
        const kind = this.soldierKind(f);
        const color = this.teamColors[f.team === 1 ? 1 : 0].main;
        const detailed = spacing * this.scale * (kind === 1 ? .98 : .84) >= 5;
        const rasterScale = detailed ? Math.max(3, Math.min(8, Math.ceil(this.scale * 1.3))) : Math.max(3, 1.5 / Math.max(.2, spacing));
        const sprite = detailed ? this.soldierSprite(kind, f.team) : null;
        const position = this.worldToScreen(f.x, f.y);
        drawn += count;
        if (position.x + width * this.scale < 0 || position.y + width * this.scale < 0 || position.x - width * this.scale > this.width || position.y - width * this.scale > this.height) continue;
        // The fallback caches each regiment at an inspectable resolution.
        // Rebuilding is needed only when the formation dimensions change.
        if (!batch.tile || batch.tileWidth !== width || batch.tileDepth !== depth || batch.rasterScale !== rasterScale || batch.detailed !== detailed || batch.kind !== kind || batch.color !== color) {
          const tile = batch.tile || document.createElement('canvas');
          tile.width = Math.ceil(width * rasterScale) + 10;
          tile.height = Math.ceil(depth * rasterScale) + 10;
          const tctx = tile.getContext('2d');
          tctx.fillStyle = color;
          const size = Math.max(1, spacing * rasterScale * (kind === 1 ? .95 : .82));
          for (let i = 0; i < count; i++) {
            const x = (batch.points[i * 2] + .5) * width * rasterScale + 5;
            const y = (batch.points[i * 2 + 1] + .5) * depth * rasterScale + 5;
            if (sprite) tctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
            else tctx.fillRect(x - size / 2, y - size / 2, size, size);
          }
          Object.assign(batch, { tile, rasterScale, rasterSize: size, tileCount: count, tileWidth: width, tileDepth: depth, detailed, kind, color });
        } else if (batch.tileCount !== count) {
          const tctx = batch.tile.getContext('2d');
          const size = batch.rasterSize;
          tctx.fillStyle = color;
          // Update only the changed soldiers, including when seeking a replay.
          for (let i = Math.min(count, batch.tileCount); i < Math.max(count, batch.tileCount); i++) {
            const x = (batch.points[i * 2] + .5) * width * batch.rasterScale + 5;
            const y = (batch.points[i * 2 + 1] + .5) * depth * batch.rasterScale + 5;
            if (count < batch.tileCount) tctx.clearRect(x - size / 2 - .25, y - size / 2 - .25, size + .5, size + .5);
            else if (sprite) tctx.drawImage(sprite, x - size / 2, y - size / 2, size, size);
            else tctx.fillRect(x - size / 2, y - size / 2, size, size);
          }
          batch.tileCount = count;
        }
        ctx.save();
        // The cached regiment cannot crowd up, so the fallback simply cuts it off at each line of contact.
        for (const line of (this.contacts && this.contacts.get(f.id)) || []) {
          const far = (width + depth) * this.scale + 40, d = line[2] * this.scale + 1;
          const ex = position.x + line[0] * d, ey = position.y + line[1] * d, tx = -line[1] * far, ty = line[0] * far;
          ctx.beginPath();
          ctx.moveTo(ex + tx, ey + ty); ctx.lineTo(ex - tx, ey - ty);
          ctx.lineTo(ex - tx - line[0] * far * 2, ey - ty - line[1] * far * 2); ctx.lineTo(ex + tx - line[0] * far * 2, ey + ty - line[1] * far * 2);
          ctx.closePath(); ctx.clip();
        }
        ctx.translate(position.x, position.y);
        ctx.rotate((f.angle || 0) + Math.PI / 2);
        ctx.scale(this.scale, this.scale);
        ctx.globalAlpha = f.status === 'routing' ? .8 : 1;
        ctx.drawImage(batch.tile, -width / 2 - 5 / batch.rasterScale, -depth / 2 - 5 / batch.rasterScale,
          batch.tile.width / batch.rasterScale, batch.tile.height / batch.rasterScale);
        ctx.restore();
      }
      this.stats.drawnSoldiers = drawn;
    }

    // ---- Effects ----------------------------------------------------------

    puff(color) {
      let sprite = this.puffs.get(color);
      if (!sprite) {
        sprite = document.createElement('canvas'); sprite.width = sprite.height = 64;
        const g = sprite.getContext('2d'), gradient = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        gradient.addColorStop(0, `rgba(${color},1)`); gradient.addColorStop(.45, `rgba(${color},.62)`); gradient.addColorStop(1, `rgba(${color},0)`);
        g.fillStyle = gradient; g.fillRect(0, 0, 64, 64);
        this.puffs.set(color, sprite);
      }
      return sprite;
    }

    drawBattleEffects(ctx, formations, opts) {
      const scale = this.scale, time = opts.time || 0;
      const dust = this.terrainVariant === 'austerlitz' ? '206,206,196' : this.terrainVariant === 'hastings' ? '150,140,104' : '184,162,116';
      const haze = (x, y, r, opacity, color) => {
        if (opacity <= .004) return;
        const p = this.worldToScreen(x, y), radius = Math.max(1, r * scale);
        if (p.x < -radius || p.y < -radius || p.x > this.width + radius || p.y > this.height + radius) return;
        ctx.globalAlpha = Math.min(1, opacity);
        ctx.drawImage(this.puff(color), p.x - radius, p.y - radius, radius * 2, radius * 2);
        ctx.globalAlpha = 1;
      };
      const rand = (seed, i) => { const v = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453; return v - Math.floor(v); };
      for (const f of formations) {
        if (!(f.count > 0) || f.fled || f.away) continue;
        if (!opts.paused && ['moving', 'charging', 'routing'].includes(f.status)) {
          const horse = f.type === 'cavalry', fast = f.status !== 'moving';
          const cos = Math.cos(f.angle), sin = Math.sin(f.angle), puffs = horse && fast ? 3 : 2;
          for (let i = 0; i < puffs; i++) {
            const phase = (time * .7 + f.id * .371 + i / puffs) % 1;
            const across = ((i + .5) / puffs - .5) * (f.width || 100) * .7;
            const behind = (f.depth || 60) * .4 + phase * 22;
            haze(f.x - cos * behind - sin * across, f.y - sin * behind + cos * across,
              9 + phase * (horse ? 20 : 13), (1 - phase) * (horse ? (fast ? .34 : .22) : .13), dust);
          }
        }
      }
      for (const effect of (opts.effects || [])) {
        const age = time - effect.time, life = effect.life || 1;
        if (age < 0 || age > life) continue;
        const t = clamp(age / life, 0, 1), seed = Number(effect.id) || 0;
        const tx = effect.tx == null ? effect.x : effect.tx, ty = effect.ty == null ? effect.y : effect.ty;
        const facing = effect.a == null ? Math.atan2(ty - effect.y, tx - effect.x) : effect.a;
        const fx = Math.cos(facing), fy = Math.sin(facing), px = -fy, py = fx;
        const width = effect.w || 60, distance = Math.hypot(tx - effect.x, ty - effect.y);
        if (effect.type === 'arrow') {
          const flight = clamp(distance / 240, .45, life * .7), spread = effect.tw || width;
          const count = Math.round(clamp(width / 7, 7, 20) * clamp(scale * 1.1, .45, 1));
          const lift = Math.min(58, distance * .2), streak = Math.max(3.5, 5.5 * scale);
          ctx.lineCap = 'round';
          for (let i = 0; i < count; i++) {
            const r1 = rand(seed, i), r2 = rand(seed + 3.3, i), r3 = rand(seed + 7.7, i), delay = r3 * .28;
            const u = (age - delay) / flight;
            if (u < 0) continue;
            const sx = effect.x + px * (r1 - .5) * width, sy = effect.y + py * (r1 - .5) * width;
            const ex = tx + px * (r2 - .5) * spread * .9 + (r3 - .5) * 16, ey = ty + py * (r2 - .5) * spread * .9 + (r1 - .5) * 16;
            if (u >= 1) {
              const fade = clamp(1 - (age - delay - flight) / Math.max(.2, life - flight - delay), 0, 1);
              const p = this.worldToScreen(ex, ey);
              ctx.strokeStyle = `rgba(58,48,30,${fade * .55})`; ctx.lineWidth = Math.max(.7, scale * .5);
              ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - streak * .25, p.y - streak * .55); ctx.stroke();
              continue;
            }
            const gx = mix(sx, ex, u), gy = mix(sy, ey, u), arc = Math.sin(u * Math.PI) * lift;
            const p = this.worldToScreen(gx, gy - arc);
            const direction = Math.atan2(ey - sy - Math.cos(u * Math.PI) * Math.PI * lift, ex - sx);
            if (scale > 1.2) {
              const shadow = this.worldToScreen(gx, gy);
              ctx.strokeStyle = 'rgba(20,22,12,.16)'; ctx.lineWidth = Math.max(.7, scale * .5);
              ctx.beginPath(); ctx.moveTo(shadow.x - Math.cos(direction) * streak * .6, shadow.y); ctx.lineTo(shadow.x, shadow.y); ctx.stroke();
            }
            ctx.strokeStyle = 'rgba(52,44,28,.88)'; ctx.lineWidth = Math.max(.8, scale * .55);
            ctx.beginPath(); ctx.moveTo(p.x - Math.cos(direction) * streak, p.y - Math.sin(direction) * streak); ctx.lineTo(p.x, p.y); ctx.stroke();
          }
        } else if (effect.type === 'musket') {
          const frontX = effect.x + fx * 9, frontY = effect.y + fy * 9;
          const shots = Math.round(clamp(width / 9, 5, 18));
          for (let i = 0; i < shots; i++) {
            const local = age - rand(seed, i) * .34;
            if (local < 0 || local > .1) continue;
            const o = ((i + .5) / shots - .5) * width;
            const p = this.worldToScreen(frontX + px * o, frontY + py * o), glow = 1 - local / .1;
            const tip = this.worldToScreen(frontX + px * o + fx * 6, frontY + py * o + fy * 6);
            ctx.strokeStyle = `rgba(255,226,150,${glow})`; ctx.lineWidth = Math.max(1, scale * .9); ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(tip.x, tip.y); ctx.stroke();
            ctx.fillStyle = `rgba(255,246,214,${glow})`; ctx.beginPath(); ctx.arc(p.x, p.y, Math.max(1.3, scale * 1.5), 0, Math.PI * 2); ctx.fill();
          }
          const puffs = Math.round(clamp(width / 20, 3, 8));
          for (let i = 0; i < puffs; i++) {
            const born = rand(seed + 1.7, i) * .3, local = age - born;
            if (local < 0) continue;
            const k = local / (life - born), o = ((i + rand(seed, i + 20)) / puffs - .5) * width;
            haze(frontX + px * o + fx * (4 + local * 6) + local * 5, frontY + py * o + fy * (4 + local * 6) - local * 3,
              5 + 15 * Math.sqrt(k) + rand(seed, i + 9) * 4, .36 * Math.pow(1 - k, 1.2), '226,223,208');
          }
        } else if (effect.type === 'cannon') {
          const muzzleX = effect.x + fx * 12, muzzleY = effect.y + fy * 12;
          if (age < .14) {
            const p = this.worldToScreen(muzzleX, muzzleY), glow = 1 - age / .14, r = Math.max(5, 9 * scale);
            ctx.globalAlpha = glow; ctx.drawImage(this.puff('255,214,130'), p.x - r, p.y - r, r * 2, r * 2); ctx.globalAlpha = 1;
          }
          for (let i = 0; i < 5; i++) {
            const k = t, reach = i * 7 + age * 7;
            haze(muzzleX + fx * reach + age * 5 + (rand(seed, i) - .5) * 8, muzzleY + fy * reach - age * 3 + (rand(seed, i + 5) - .5) * 8,
              8 + 20 * Math.sqrt(k) + i, .4 * Math.pow(1 - k, 1.1), '222,218,204');
          }
          const flight = clamp(distance / 650, .35, .9), u = age / flight;
          if (u < 1) {
            const bx = mix(muzzleX, tx, u), by = mix(muzzleY, ty, u), hop = Math.sin(u * Math.PI) * Math.min(14, distance * .03);
            const shadow = this.worldToScreen(bx, by), ball = this.worldToScreen(bx, by - hop), r = Math.max(1.4, 1.3 * scale);
            ctx.fillStyle = 'rgba(16,16,10,.25)'; ctx.beginPath(); ctx.ellipse(shadow.x, shadow.y, r, r * .6, 0, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = 'rgba(28,26,22,.95)'; ctx.beginPath(); ctx.arc(ball.x, ball.y, r, 0, Math.PI * 2); ctx.fill();
          } else if (age - flight < .7) {
            const v = (age - flight) / .7, p = this.worldToScreen(tx, ty);
            haze(tx, ty, 6 + 24 * v, .5 * (1 - v), '120,98,62');
            ctx.strokeStyle = `rgba(74,58,34,${(1 - v) * .8})`; ctx.lineWidth = Math.max(1, scale * .8); ctx.lineCap = 'round';
            for (let i = 0; i < 8; i++) {
              const a = -Math.PI * (.12 + .76 * rand(seed, i + 30)), reach = (5 + 15 * v * (.5 + rand(seed, i + 40))) * scale;
              ctx.beginPath(); ctx.moveTo(p.x + Math.cos(a) * reach * .45, p.y + Math.sin(a) * reach * .45); ctx.lineTo(p.x + Math.cos(a) * reach, p.y + Math.sin(a) * reach); ctx.stroke();
            }
          }
        } else if (effect.type === 'impact') {
          const span = effect.tw || 40, heavy = effect.charge ? 1 : 0;
          for (let i = 0; i < 2 + heavy; i++) {
            const o = (rand(seed, i) - .5) * span * .8;
            haze(tx + px * o, ty + py * o, 4 + t * (12 + heavy * 9), (1 - t) * (.26 + heavy * .14), dust);
          }
          if (scale > .5) {
            ctx.lineCap = 'round'; ctx.lineWidth = Math.max(.8, scale * .45);
            for (let i = 0; i < 4 + heavy * 4; i++) {
              if (rand(seed + Math.floor(time * 11), i) < .5) continue;
              const o = (rand(seed, i + 11) - .5) * span * .9, a = rand(seed, i + 17) * Math.PI;
              const p = this.worldToScreen(tx + px * o + (rand(seed, i + 3) - .5) * 5, ty + py * o + (rand(seed, i + 4) - .5) * 5);
              const reach = Math.max(1.6, 2.1 * scale);
              ctx.strokeStyle = `rgba(255,250,228,${(1 - t) * .85})`;
              ctx.beginPath(); ctx.moveTo(p.x - Math.cos(a) * reach, p.y - Math.sin(a) * reach); ctx.lineTo(p.x + Math.cos(a) * reach, p.y + Math.sin(a) * reach); ctx.stroke();
            }
          }
        }
      }
    }

    // ---- Overlay ----------------------------------------------------------

    drawGlyph(ctx, f) {
      ctx.beginPath();
      if (f.type === 'artillery') {
        ctx.moveTo(-5, 1); ctx.lineTo(5, -2); ctx.moveTo(-4, -2); ctx.lineTo(5, -5);
        ctx.moveTo(-1, 3); ctx.arc(-3, 3, 2, 0, Math.PI * 2); ctx.moveTo(5, 3); ctx.arc(3, 3, 2, 0, Math.PI * 2);
      } else if (f.type === 'cavalry') {
        ctx.moveTo(-5, 3); ctx.lineTo(0, -3); ctx.lineTo(5, 3);
        ctx.moveTo(-5, -1); ctx.lineTo(0, -7); ctx.lineTo(5, -1);
      } else if (f.weapon === 'musket') {
        ctx.moveTo(-5, 5); ctx.lineTo(5, -5); ctx.moveTo(-5, 2); ctx.lineTo(-2, 5);
        ctx.moveTo(0, -3); ctx.lineTo(3, 0);
      } else if (f.type === 'archers' || f.type === 'archer') {
        ctx.arc(-2, 0, 6, -Math.PI / 2, Math.PI / 2);
        ctx.moveTo(-2, -6); ctx.lineTo(-2, 6);
        ctx.moveTo(-6, 0); ctx.lineTo(7, 0); ctx.moveTo(4, -2); ctx.lineTo(7, 0); ctx.lineTo(4, 2);
      } else if (f.weapon === 'spear') {
        ctx.moveTo(0, 6); ctx.lineTo(0, -6); ctx.moveTo(-2.5, -3); ctx.lineTo(0, -7); ctx.lineTo(2.5, -3);
        ctx.moveTo(-4, 2); ctx.lineTo(4, 2);
      } else {
        ctx.moveTo(-4, 5); ctx.lineTo(4, -5);
        ctx.moveTo(4, 5); ctx.lineTo(-4, -5);
        ctx.moveTo(-5, 2); ctx.lineTo(-2, 5);
        ctx.moveTo(2, 5); ctx.lineTo(5, 2);
      }
      ctx.stroke();
    }

    drawOverlay(formations, selectedIds, opts) {
      const ctx = this.overlayContext;
      const scale = this.scale, time = opts.time || 0;
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
      ctx.globalAlpha = 1;
      ctx.clearRect(0, 0, this.width, this.height);
      const present = f => f.count > 0 && !f.fled && !f.away;

      // Sharpened stakes stay in the ground where the archers planted them.
      for (const f of formations) {
        if (!f.stakes || !Number.isFinite(f.stakeX)) continue;
        const fx = Math.cos(f.stakeAngle), fy = Math.sin(f.stakeAngle), reach = f.depth / 2 + 7, half = f.width / 2 + 4;
        const n = clamp(Math.round(f.width / 9), 5, 40), len = clamp(8 * scale, 3, 13);
        ctx.save(); ctx.lineCap = 'round'; ctx.globalAlpha = f.staked ? 1 : .55;
        for (const [color, width] of [['rgba(24,18,10,.8)', 3], ['#c9ae7c', 1.3]]) {
          ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath();
          for (let i = 0; i < n; i++) {
            const across = -half + (i + .5) * (2 * half / n);
            const p = this.worldToScreen(f.stakeX + fx * reach - fy * across, f.stakeY + fy * reach + fx * across);
            ctx.moveTo(p.x - fx * len * .25, p.y - fy * len * .25); ctx.lineTo(p.x + fx * len * .75, p.y + fy * len * .75);
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      const goal = opts.objective;
      if (goal) {
        const p = this.worldToScreen(goal.x, goal.y), r = goal.r * scale;
        const holder = hex(this.teamColors[goal.holder === 1 ? 1 : 0].main), taker = hex(this.teamColors[goal.holder === 1 ? 0 : 1].main);
        ctx.save();
        ctx.fillStyle = rgba(holder, .05); ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = 'rgba(18,20,12,.35)'; ctx.lineWidth = 4; ctx.setLineDash([12, 9]); ctx.lineDashOffset = -time * 2; ctx.stroke();
        ctx.strokeStyle = rgba(blend(holder, [255, 255, 255], .25), .9); ctx.lineWidth = 2; ctx.stroke();
        ctx.setLineDash([]);
        if (goal.progress > 0) {
          ctx.strokeStyle = rgba(blend(taker, [255, 255, 255], .2), .95); ctx.lineWidth = 5; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.arc(p.x, p.y, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * goal.progress); ctx.stroke();
        }
        const label = goal.label || String(goal.name || 'Objective').toUpperCase();
        ctx.font = '600 11px "Inter", "Segoe UI", Arial, sans-serif';
        const w = ctx.measureText(label).width + 30, y = p.y - r - 4;
        ctx.fillStyle = 'rgba(16,20,18,.82)'; roundedRect(ctx, p.x - w / 2, y - 11, w, 22, 11); ctx.fill();
        ctx.fillStyle = rgba(holder, 1); ctx.strokeStyle = 'rgba(245,238,214,.9)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(p.x - w / 2 + 12, y, 4.5, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#f1ead3'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(label, p.x - w / 2 + 22, y + .5);
        ctx.restore();
      }

      // Before the battle: the ground the player may deploy on.
      const zone = opts.deployment;
      if (zone) {
        const a = this.worldToScreen(zone.x0, zone.y0), b = this.worldToScreen(zone.x1, zone.y1), mine = hex(this.teamColors[0].main);
        const active = !!opts.deployPreview, refused = active && opts.deployPreview.problem === 'zone';
        ctx.save();
        ctx.fillStyle = rgba(mine, active ? .09 : .045); ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        ctx.strokeStyle = 'rgba(18,20,12,.35)'; ctx.lineWidth = 4; ctx.setLineDash([10, 8]); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
        ctx.strokeStyle = refused ? 'rgba(255,122,96,.95)' : rgba(blend(mine, [255, 255, 255], .3), active ? .95 : .6); ctx.lineWidth = 1.6; ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y);
        ctx.setLineDash([]);
        const label = opts.deployLabel || 'DEPLOYMENT ZONE';
        ctx.font = '600 10px "Inter", "Segoe UI", Arial, sans-serif';
        const w = ctx.measureText(label).width + 18, south = zone.y0 > 600 || zone.y1 > 900;
        const x = clamp(Math.min(a.x, b.x) + w / 2 + 10, w / 2 + 8, this.width - w / 2 - 8), y = clamp(south ? b.y - 13 : a.y + 13, 14, this.height - 14);
        ctx.fillStyle = 'rgba(16,20,18,.78)'; roundedRect(ctx, x - w / 2, y - 9, w, 18, 9); ctx.fill();
        ctx.fillStyle = '#f1ead3'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, x, y + .5);
        ctx.restore();
      }

      for (const f of formations) {
        if (!selectedIds.has(f.id) || !present(f) || !(f.range > 65)) continue;
        const p = this.worldToScreen(f.x, f.y), r = f.range * scale * (opts.rangeFactor || 1);
        const arc = f.type === 'artillery' ? .55 : f.weapon === 'musket' ? .8 : 1.05;
        ctx.save(); ctx.translate(p.x, p.y);
        ctx.strokeStyle = 'rgba(250,244,210,.3)'; ctx.lineWidth = 1; ctx.setLineDash([4, 7]);
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(252,246,205,.07)'; ctx.strokeStyle = 'rgba(252,246,205,.5)';
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.arc(0, 0, r, (f.angle || 0) - arc, (f.angle || 0) + arc); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.restore();
      }

      // Guns stand along the battery's frontage.
      for (const f of formations) {
        if (f.type !== 'artillery' || !present(f) || f.status === 'routing') continue;
        const p = this.worldToScreen(f.x, f.y), angle = (f.angle || 0) + Math.PI / 2;
        const guns = Math.max(1, Math.min(8, Math.floor(f.guns || f.initial / 80 || 2)));
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(angle);
        const icon = this.soldierSprite(4, f.team), size = clamp(13 * scale, 6, 38);
        for (let i = 0; i < guns; i++) {
          const x = ((i + .5) / guns - .5) * (f.width || 100) * scale;
          ctx.drawImage(icon, x - size / 2, -(f.depth || 60) * scale * .22 - size / 2, size, size);
        }
        ctx.restore();
      }

      this.drawBattleEffects(ctx, formations, opts);

      if (opts.fog > .01) {
        const T = 1100, bounds = this.viewBounds(), ox = (time * 14) % T, oy = (time * 5) % T;
        ctx.save();
        // Fog thins as the camera drops so close fighting stays readable.
        const thin = clamp(1.25 / scale, .3, 1);
        ctx.fillStyle = `rgba(226,231,228,${opts.fog * .15 * thin})`; ctx.fillRect(0, 0, this.width, this.height);
        ctx.setTransform(scale * this.dpr, 0, 0, scale * this.dpr, (this.width / 2 - this.view.cx * scale) * this.dpr, (this.height / 2 - this.view.cy * scale) * this.dpr);
        ctx.globalAlpha = Math.min(1, opts.fog * .72 * thin);
        for (let x = Math.floor((bounds.x - ox) / T) * T + ox; x < bounds.x + bounds.w; x += T) {
          for (let y = Math.floor((bounds.y - oy) / T) * T + oy; y < bounds.y + bounds.h; y += T) ctx.drawImage(this.fogTile, x, y, T, T);
        }
        ctx.restore();
      }

      // Orders are drawn underneath flags and the selection outline.
      const friendly = this.teamColors[0], ghost = (x, y, angle, f, alpha, tint = '250,246,222', fill = .16) => {
        const p = this.worldToScreen(x, y);
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(angle + Math.PI / 2);
        const w = (f.width || 100) * scale, d = (f.depth || 60) * scale;
        ctx.fillStyle = `rgba(${tint},${alpha * fill})`; ctx.strokeStyle = `rgba(${tint},${alpha * .85})`; ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 4]); roundedRect(ctx, -w / 2, -d / 2, w, d, 3); ctx.fill(); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = `rgba(${tint},${alpha})`;
        ctx.beginPath(); ctx.moveTo(-6, -d / 2 - 3); ctx.lineTo(0, -d / 2 - 12); ctx.lineTo(6, -d / 2 - 3); ctx.closePath(); ctx.fill();
        ctx.restore();
      };
      for (const f of formations) {
        if (!selectedIds.has(f.id) || !present(f)) continue;
        const legs = [];
        if (f.command !== 'hold' && f.command !== 'route') {
          const target = f.targetId != null ? formations.find(other => other.id === f.targetId && other.count > 0) : null;
          const tx = target ? target.x : f.targetX, ty = target ? target.y : f.targetY;
          if (tx != null && ty != null && Math.hypot(tx - f.x, ty - f.y) >= 8) {
            const path = Array.isArray(f._path) ? f._path.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y)) : [];
            legs.push({ points: [...path, { x: tx, y: ty }], attack: !!target, facing: f._faceAngle });
          }
        }
        for (const order of (Array.isArray(f._orders) ? f._orders : [])) {
          const target = order.targetId != null ? formations.find(other => other.id === order.targetId && other.count > 0) : null;
          legs.push({ points: [target ? { x: target.x, y: target.y } : { x: order.x, y: order.y }], attack: !!target, facing: order.facing, queued: true });
        }
        let from = this.worldToScreen(f.x, f.y), step = 0;
        for (const leg of legs) {
          const points = leg.points.map(p => this.worldToScreen(p.x, p.y)), to = points[points.length - 1];
          ctx.save();
          ctx.strokeStyle = 'rgba(14,16,10,.4)'; ctx.lineWidth = 4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
          ctx.beginPath(); ctx.moveTo(from.x, from.y); for (const p of points) ctx.lineTo(p.x, p.y); ctx.stroke();
          ctx.strokeStyle = leg.attack ? 'rgba(255,128,96,.95)' : 'rgba(250,244,214,.95)';
          ctx.lineWidth = 1.8; ctx.setLineDash(leg.queued ? [2, 6] : [7, 5]); ctx.lineDashOffset = -time * 8;
          ctx.beginPath(); ctx.moveTo(from.x, from.y); for (const p of points) ctx.lineTo(p.x, p.y); ctx.stroke();
          ctx.setLineDash([]);
          const last = [from, ...points].slice(0, -1).reverse().find(p => Math.hypot(p.x - to.x, p.y - to.y) > 1) || from;
          ctx.translate(to.x, to.y);
          if (leg.attack) {
            ctx.rotate(Math.atan2(to.y - last.y, to.x - last.x));
            ctx.beginPath(); ctx.moveTo(-11, -6); ctx.lineTo(0, 0); ctx.lineTo(-11, 6); ctx.stroke();
            ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.stroke();
          } else {
            ctx.fillStyle = 'rgba(250,244,214,.95)'; ctx.strokeStyle = 'rgba(14,16,10,.55)'; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.arc(0, 0, leg.queued ? 5.5 : 4, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            if (leg.queued) { ctx.fillStyle = '#1b1d14'; ctx.font = '700 8px Arial, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(String(++step), 0, .5); }
          }
          ctx.restore();
          const end = leg.points[leg.points.length - 1];
          if (!leg.attack && Number.isFinite(leg.facing)) ghost(end.x, end.y, leg.facing, f, .8);
          from = to;
        }
      }
      const preview = opts.facingPreview;
      if (preview) for (const item of preview.items) ghost(item.x, item.y, preview.angle, item, 1);
      // Guide markers: a gold ring round a formation and a pointer above its banner.
      if (opts.marks && opts.marks.length) {
        const beat = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000, pulse = .5 + .5 * Math.sin(beat * 4.2);
        for (const id of opts.marks) {
          const f = formations.find(other => other.id === id);
          if (!f || !present(f)) continue;
          const p = this.worldToScreen(f.x, f.y), w = (f.width || 100) * scale, d = (f.depth || 60) * scale, a = (f.angle || 0) + Math.PI / 2, grow = 5 + pulse * 5;
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(a);
          ctx.strokeStyle = 'rgba(16,18,10,.5)'; ctx.lineWidth = 5; roundedRect(ctx, -w / 2 - grow, -d / 2 - grow, w + grow * 2, d + grow * 2, 6); ctx.stroke();
          ctx.strokeStyle = `rgba(240,200,104,${.75 + pulse * .25})`; ctx.lineWidth = 2.4; ctx.stroke();
          ctx.restore();
          const half = (Math.abs(Math.sin(a)) * w + Math.abs(Math.cos(a)) * d) / 2, top = p.y - Math.max(14, half + 7) - 20 - pulse * 6;
          ctx.fillStyle = 'rgba(240,200,104,1)'; ctx.strokeStyle = 'rgba(16,18,10,.7)'; ctx.lineWidth = 1.5;
          ctx.beginPath(); ctx.moveTo(p.x - 8, top - 11); ctx.lineTo(p.x + 8, top - 11); ctx.lineTo(p.x, top); ctx.closePath(); ctx.fill(); ctx.stroke();
        }
      }
      const placing = opts.deployPreview;
      if (placing) for (const item of placing.items) ghost(item.x, item.y, item.angle, item, 1, placing.problem ? '255,104,80' : '250,246,222', placing.problem ? .38 : .26);

      for (const f of formations) {
        if (!present(f)) continue;
        const pos = this.worldToScreen(f.x, f.y);
        const selected = selectedIds.has(f.id), hover = opts.hoverId === f.id;
        const width = (f.width || 100) * scale;
        const depth = (f.depth || 60) * scale;
        const visualAngle = (f.angle || 0) + Math.PI / 2;
        const projectedHalfHeight = (Math.abs(Math.sin(visualAngle)) * width + Math.abs(Math.cos(visualAngle)) * depth) / 2;
        if (pos.x < -200 || pos.y < -200 || pos.x > this.width + 200 || pos.y > this.height + 200) continue;
        const team = this.teamColors[f.team === 1 ? 1 : 0], main = hex(team.main);
        const routing = f.status === 'routing';
        const luminance = (main[0] * .299 + main[1] * .587 + main[2] * .114) / 255;
        if (selected || hover) {
          ctx.save();
          ctx.translate(pos.x, pos.y); ctx.rotate(visualAngle);
          ctx.strokeStyle = 'rgba(14,16,10,.5)'; ctx.lineWidth = selected ? 4 : 3;
          roundedRect(ctx, -width / 2 - 4, -depth / 2 - 4, width + 8, depth + 8, 4); ctx.stroke();
          ctx.strokeStyle = selected ? 'rgba(255,247,216,.98)' : f.team === 1 ? 'rgba(255,170,140,.9)' : 'rgba(255,247,216,.7)';
          ctx.lineWidth = selected ? 2 : 1.4;
          if (!selected) ctx.setLineDash([6, 4]);
          roundedRect(ctx, -width / 2 - 4, -depth / 2 - 4, width + 8, depth + 8, 4); ctx.stroke();
          ctx.setLineDash([]);
          if (selected) {
            // A bright bar and chevron mark the front rank.
            ctx.lineWidth = 3.5; ctx.lineCap = 'round';
            ctx.beginPath(); ctx.moveTo(-width / 2 + 2, -depth / 2 - 4); ctx.lineTo(width / 2 - 2, -depth / 2 - 4); ctx.stroke();
            ctx.fillStyle = 'rgba(255,247,214,.96)';
            ctx.beginPath(); ctx.moveTo(-6, -depth / 2 - 7); ctx.lineTo(0, -depth / 2 - 16); ctx.lineTo(6, -depth / 2 - 7); ctx.closePath(); ctx.fill();
          }
          ctx.restore();
        }

        const flagX = pos.x;
        const flagY = pos.y - Math.max(14, projectedHalfHeight + 7);
        const flagW = selected ? 28 : 24;
        const flagH = selected ? 21 : 18;
        ctx.save();
        ctx.globalAlpha = routing ? .78 : 1;
        ctx.lineWidth = 1.4;
        ctx.strokeStyle = 'rgba(24,24,16,.8)';
        ctx.beginPath(); ctx.moveTo(flagX, flagY + flagH / 2); ctx.lineTo(flagX, flagY + flagH / 2 + 9); ctx.stroke();
        ctx.fillStyle = 'rgba(10,12,6,.4)'; roundedRect(ctx, flagX - flagW / 2 + 1, flagY - flagH / 2 + 2.5, flagW, flagH, 3); ctx.fill();
        roundedRect(ctx, flagX - flagW / 2, flagY - flagH / 2, flagW, flagH, 3);
        ctx.fillStyle = routing ? '#efece2' : team.main; ctx.fill();
        ctx.strokeStyle = selected ? '#fff6da' : f.general ? '#f4cd55' : luminance > .6 ? 'rgba(40,40,30,.8)' : 'rgba(250,244,224,.8)';
        ctx.lineWidth = selected || f.general ? 2 : 1; ctx.stroke();
        ctx.save(); ctx.translate(flagX, flagY - 1);
        ctx.strokeStyle = routing ? rgba(shade(main, .8), 1) : luminance > .6 ? '#2a2a22' : '#f6efd9'; ctx.lineWidth = 1.5;
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        if (routing) { ctx.beginPath(); ctx.moveTo(-5, 5); ctx.lineTo(-5, -5); ctx.lineTo(5, -2.5); ctx.lineTo(-5, 0); ctx.stroke(); }
        else this.drawGlyph(ctx, f);
        ctx.restore();
        // Strength above morale, read at a glance.
        const barY = flagY + flagH / 2 + 1.5;
        const strength = clamp(f.count / Math.max(1, f.initial || f.count), 0, 1), morale = clamp((f.morale == null ? 100 : f.morale) / 100, 0, 1);
        ctx.fillStyle = 'rgba(12,14,10,.8)'; ctx.fillRect(flagX - flagW / 2, barY, flagW, 7);
        ctx.fillStyle = '#f3ecd4'; ctx.fillRect(flagX - flagW / 2 + 1, barY + 1, (flagW - 2) * strength, 2);
        ctx.fillStyle = morale > .55 ? '#7fd06d' : morale > .32 ? '#eab53c' : '#e8573c';
        ctx.fillRect(flagX - flagW / 2 + 1, barY + 4, (flagW - 2) * morale, 2);
        if (f.general) {
          ctx.fillStyle = '#f4cd55'; ctx.strokeStyle = 'rgba(30,24,8,.8)'; ctx.lineWidth = .8;
          ctx.beginPath();
          for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 2.5 : 5.6; ctx.lineTo(flagX + Math.cos(a) * r, flagY - flagH / 2 - 7 + Math.sin(a) * r); }
          ctx.closePath(); ctx.fill(); ctx.stroke();
        }
        if (f.flanked && !routing) {
          const x = flagX - flagW / 2 - 9, pulse = .75 + .25 * Math.sin(time * 9);
          ctx.globalAlpha = pulse;
          ctx.fillStyle = f.flanked > 1 ? '#e8452f' : '#f0a530'; ctx.strokeStyle = 'rgba(20,12,6,.85)'; ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x, flagY - 7); ctx.lineTo(x + 7, flagY + 6); ctx.lineTo(x - 7, flagY + 6); ctx.closePath(); ctx.fill(); ctx.stroke();
          ctx.fillStyle = '#1c1208'; ctx.fillRect(x - .9, flagY - 2.5, 1.8, 5); ctx.fillRect(x - .9, flagY + 3.3, 1.8, 1.6);
          ctx.globalAlpha = 1;
        } else if (f.engaged && !routing) {
          const x = flagX + flagW / 2 + 8;
          ctx.fillStyle = 'rgba(16,18,12,.85)'; ctx.beginPath(); ctx.arc(x, flagY, 6.5, 0, Math.PI * 2); ctx.fill();
          ctx.strokeStyle = '#f6e7b4'; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
          ctx.beginPath(); ctx.moveTo(x - 3.2, flagY + 3.2); ctx.lineTo(x + 3.2, flagY - 3.2); ctx.moveTo(x + 3.2, flagY + 3.2); ctx.lineTo(x - 3.2, flagY - 3.2); ctx.stroke();
        }
        ctx.restore();

        if (selected || hover || this.view.zoom >= 1.8) {
          const label = f.name || f.label || `${f.type === 'cavalry' ? 'Cavalry' : f.type === 'archers' ? 'Archers' : 'Infantry'} ${f.id + 1}`;
          const textY = pos.y + Math.max(16, projectedHalfHeight + 15);
          ctx.font = `${selected ? '600' : '500'} 11px "Inter", "Segoe UI", Arial, sans-serif`;
          const textWidth = ctx.measureText(label).width;
          ctx.fillStyle = selected ? 'rgba(250,244,220,.94)' : 'rgba(16,20,18,.8)';
          roundedRect(ctx, pos.x - textWidth / 2 - 7, textY - 10, textWidth + 14, 18, 4);
          ctx.fill();
          ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
          ctx.fillStyle = selected ? '#1d2118' : '#f1ead3';
          ctx.fillText(label, pos.x, textY + 3);
        }
      }

      const rect = opts.selectionRect;
      if (rect) {
        ctx.fillStyle = 'rgba(250,246,214,.12)';
        ctx.strokeStyle = '#fbf5d9'; ctx.lineWidth = 1;
        ctx.fillRect(rect.x, rect.y, rect.w, rect.h);
        ctx.strokeRect(rect.x + .5, rect.y + .5, rect.w, rect.h);
      }

      if (this.width > 640) {
        ctx.save();
        ctx.translate(this.width - 36, 44);
        ctx.fillStyle = 'rgba(16,20,18,.55)'; ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#f1ead3'; ctx.strokeStyle = 'rgba(241,234,211,.55)'; ctx.lineWidth = 1;
        ctx.font = '600 9px Georgia, serif'; ctx.textAlign = 'center';
        ctx.fillText('N', 0, -9);
        ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4.5, 9); ctx.lineTo(0, 5.5); ctx.lineTo(-4.5, 9); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }

    // Small strategic map: terrain, both armies and the current view.
    drawMinimap(canvas, formations, selectedIds) {
      const ctx = canvas.getContext('2d'), w = canvas.width, h = canvas.height;
      if (!ctx || this.terrainDirty) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.drawImage(this.miniCanvas, 0, 0, w, h);
      ctx.fillStyle = 'rgba(8,12,8,.2)'; ctx.fillRect(0, 0, w, h);
      const sx = w / WORLD_W, sy = h / WORLD_H;
      for (const f of formations) {
        if (!(f.count > 0) || f.fled || f.away) continue;
        const bw = Math.max(6, (f.width || 100) * sx), bh = Math.max(3.5, (f.depth || 60) * sy);
        ctx.save(); ctx.translate(f.x * sx, f.y * sy); ctx.rotate((f.angle || 0) + Math.PI / 2);
        ctx.globalAlpha = f.status === 'routing' ? .5 : 1;
        ctx.fillStyle = this.teamColors[f.team === 1 ? 1 : 0].main; ctx.fillRect(-bw / 2, -bh / 2, bw, bh);
        const chosen = selectedIds && selectedIds.has(f.id);
        ctx.strokeStyle = chosen ? '#ffffff' : 'rgba(10,12,8,.8)'; ctx.lineWidth = chosen ? 1.6 : .8;
        ctx.strokeRect(-bw / 2, -bh / 2, bw, bh);
        ctx.restore();
      }
      const view = this.viewBounds();
      const x0 = clamp(view.x * sx, 1, w - 1), y0 = clamp(view.y * sy, 1, h - 1);
      const x1 = clamp((view.x + view.w) * sx, 1, w - 1), y1 = clamp((view.y + view.h) * sy, 1, h - 1);
      ctx.strokeStyle = 'rgba(10,12,8,.7)'; ctx.lineWidth = 3; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
      ctx.strokeStyle = '#fbf5d9'; ctx.lineWidth = 1.4; ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    }

    destroy() {
      if (this.resizeObserver) this.resizeObserver.disconnect();
      if (this.gl) {
        this.gl.deleteBuffer(this.buffer);
        this.gl.deleteProgram(this.program);
      }
      for (const canvas of this.layers) canvas.remove();
      this.batches.clear();
    }
  }

  BattleRenderer.PALETTES = PALETTES;
  window.BattleRenderer = BattleRenderer;
})();
