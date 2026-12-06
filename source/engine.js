(function (global) {
  'use strict';

  const WIDTH = 1800;
  const HEIGHT = 1200;
  const TAU = Math.PI * 2;
  const NORTH = -Math.PI / 2;
  const SOUTH = Math.PI / 2;
  const MELEE_GAP = 5;
  const MELEE_RATE = 0.0026;
  const PUSH_RATE = 7;
  const clamp = (n, low, high) => Math.max(low, Math.min(high, n));
  // A formation that is `away` has not yet reached the field: it cannot fight, be seen or be ordered.
  const viable = (f) => f.count > 0 && !f.away && f.status !== 'routing' && f.status !== 'defeated';
  // Still on the field, whether fighting or running.
  const present = (f) => f.count > 0 && !f.away && !f.fled && f.status !== 'defeated';
  // Archers behind sharpened stakes keep that protection only where they planted them.
  const planted = (f) => f.stakes && Math.hypot(f.x - f.stakeX, f.y - f.stakeY) < 40;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const angleDistance = (a, b) => Math.abs(wrap(a - b));
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

  const QUALITY = {
    levy: {label: 'Levy', skill: 0.84, resolve: 1.3},
    regular: {label: 'Regular', skill: 1, resolve: 1},
    veteran: {label: 'Veteran', skill: 1.13, resolve: 0.84},
    elite: {label: 'Elite', skill: 1.26, resolve: 0.7}
  };
  const ARMOUR = {
    light: {missile: 1.15, melee: 1.06, speed: 1.07},
    medium: {missile: 1, melee: 1, speed: 1},
    heavy: {missile: 0.76, melee: 0.88, speed: 0.93}
  };
  const WEAPONS = {
    cannon: {range: 580, ammo: 16, reload: 13, power: 0.14, effect: 'cannon', arc: 0.55},
    musket: {range: 285, ammo: 32, reload: 8, power: 0.024, effect: 'musket', arc: 0.8},
    bow: {range: 315, ammo: 24, reload: 6, power: 0.018, effect: 'arrow', arc: 1.05},
    longbow: {range: 345, ammo: 34, reload: 4.5, power: 0.032, effect: 'arrow', arc: 1.05},
    sling: {range: 290, ammo: 28, reload: 5.5, power: 0.016, effect: 'arrow', arc: 1.05},
    javelin: {range: 150, ammo: 10, reload: 4.5, power: 0.02, effect: 'arrow', arc: 1.05}
  };
  const SIZE = {artillery: 0.2, cavalry: 0.8, archers: 0.75, infantry: 1.2};
  const DIFFICULTY = {
    // 'drill' is the guided first battle: a slow opponent with green troops.
    drill: {skill: 0.62, think: 1.5},
    recruit: {skill: 0.9, think: 1.1},
    veteran: {skill: 1, think: 0.7},
    marshal: {skill: 1.1, think: 0.45}
  };

  // name, type, quality, armour, x, y, options. The order of each list is part
  // of the save/replay format: a formation's id is team * 12 + its index.
  const ROSTERS = {
    cannae: [
      [
        ['Iberian horse', 'cavalry', 'regular', 'heavy', 455, 800, {shock: true, role: 'wing'}],
        ['Libyan spears', 'infantry', 'veteran', 'heavy', 600, 805, {weapon: 'spear', role: 'flank'}],
        ['Gallic warriors', 'infantry', 'regular', 'light', 800, 742, {role: 'centre'}],
        ['Iberian swords', 'infantry', 'regular', 'medium', 960, 742, {role: 'centre'}],
        ['African veterans', 'infantry', 'elite', 'heavy', 1160, 805, {weapon: 'spear', size: 1.3, role: 'flank'}],
        ['Numidian horse', 'cavalry', 'veteran', 'light', 1345, 800, {weapon: 'javelin', role: 'wing'}],
        ['Hasdrubal’s cavalry', 'cavalry', 'veteran', 'heavy', 315, 800, {shock: true, role: 'wing'}],
        ['Balearic slingers', 'archers', 'veteran', 'light', 770, 668, {role: 'screen'}],
        ['Carthaginian reserve', 'infantry', 'veteran', 'medium', 880, 850, {general: true, role: 'support', partner: 2}],
        ['Libyan reserve', 'infantry', 'veteran', 'heavy', 600, 892, {weapon: 'spear', role: 'support', partner: 1}],
        ['Light skirmishers', 'archers', 'regular', 'light', 1000, 668, {role: 'screen'}],
        ['Maharbal’s horse', 'cavalry', 'veteran', 'light', 1485, 800, {role: 'wing'}]
      ],
      [
        ['Roman cavalry', 'cavalry', 'regular', 'medium', 350, 420, {role: 'wing', size: 0.65}],
        ['First legion', 'infantry', 'regular', 'heavy', 665, 432, {role: 'line'}],
        ['Second legion', 'infantry', 'regular', 'heavy', 813, 432, {role: 'line'}],
        ['Third legion', 'infantry', 'regular', 'heavy', 961, 432, {role: 'line'}],
        ['Fourth legion', 'infantry', 'regular', 'heavy', 1109, 432, {role: 'line'}],
        ['Allied cavalry', 'cavalry', 'regular', 'medium', 1430, 420, {role: 'wing', size: 0.85}],
        ['Latin allies', 'infantry', 'regular', 'medium', 665, 345, {role: 'support', partner: 1}],
        ['Velites', 'archers', 'regular', 'light', 760, 520, {role: 'screen', weapon: 'javelin'}],
        ['Veteran triarii', 'infantry', 'elite', 'heavy', 961, 345, {role: 'support', partner: 3, weapon: 'spear', general: true, size: 0.8}],
        ['Allied infantry', 'infantry', 'regular', 'medium', 813, 345, {role: 'support', partner: 2}],
        ['Roman skirmishers', 'archers', 'levy', 'light', 1010, 520, {role: 'screen'}],
        ['Italian reserve', 'infantry', 'levy', 'medium', 1109, 345, {role: 'support', partner: 4}]
      ]
    ],
    hastings: [
      [
        ['Breton knights', 'cavalry', 'regular', 'medium', 430, 968, {shock: true, role: 'wing'}],
        ['Breton infantry', 'infantry', 'regular', 'medium', 500, 868, {role: 'line'}],
        ['Norman men-at-arms', 'infantry', 'veteran', 'heavy', 745, 868, {role: 'line'}],
        ['Ducal guard', 'infantry', 'elite', 'heavy', 900, 868, {role: 'line'}],
        ['French infantry', 'infantry', 'regular', 'medium', 1300, 868, {role: 'line'}],
        ['Norman knights', 'cavalry', 'veteran', 'heavy', 820, 968, {shock: true, role: 'wing'}],
        ['Breton horse', 'cavalry', 'regular', 'light', 580, 968, {role: 'wing'}],
        ['Norman bowmen', 'archers', 'veteran', 'light', 900, 782, {role: 'screen'}],
        ['Norman reserve', 'infantry', 'regular', 'medium', 1055, 868, {role: 'line'}],
        ['French bowmen', 'archers', 'regular', 'light', 540, 782, {role: 'screen'}],
        ['Flemish bowmen', 'archers', 'regular', 'light', 1260, 782, {role: 'screen'}],
        ['William’s knights', 'cavalry', 'elite', 'heavy', 980, 968, {shock: true, general: true, role: 'reserve'}]
      ],
      [
        ['Western fyrd', 'infantry', 'levy', 'light', 456, 462, {role: 'wall', weapon: 'spear', stance: 'shieldwall', impetuous: true}],
        ['Housecarls', 'infantry', 'elite', 'heavy', 752, 455, {role: 'wall', stance: 'shieldwall'}],
        ['Royal housecarls', 'infantry', 'elite', 'heavy', 900, 452, {role: 'wall', stance: 'shieldwall'}],
        ['Harold’s guard', 'infantry', 'elite', 'heavy', 900, 368, {role: 'support', general: true}],
        ['Kentish fyrd', 'infantry', 'regular', 'medium', 1048, 455, {role: 'wall', weapon: 'spear', stance: 'shieldwall', impetuous: true}],
        ['Eastern fyrd', 'infantry', 'levy', 'light', 1344, 462, {role: 'wall', weapon: 'spear', stance: 'shieldwall', impetuous: true}],
        ['Sussex levy', 'infantry', 'levy', 'light', 604, 458, {role: 'wall', weapon: 'spear', stance: 'shieldwall', impetuous: true}],
        ['English bowmen', 'archers', 'regular', 'light', 745, 368, {role: 'volley'}],
        ['London fyrd', 'infantry', 'regular', 'medium', 1196, 458, {role: 'wall', weapon: 'spear', stance: 'shieldwall', impetuous: true}],
        ['Wessex reserve', 'infantry', 'regular', 'medium', 600, 368, {role: 'support', weapon: 'spear'}],
        ['Saxon skirmishers', 'archers', 'levy', 'light', 1055, 368, {role: 'volley'}],
        ['Northern levy', 'infantry', 'levy', 'light', 1200, 368, {role: 'support', weapon: 'spear'}]
      ]
    ],
    // Gaugamela: Alexander, outnumbered on an open plain, against Darius.
    gaugamela: [
      [
        ['Companion cavalry', 'cavalry', 'elite', 'heavy', 1290, 800, {shock: true, general: true, role: 'strike', after: 45}],
        ['Hypaspists', 'infantry', 'elite', 'medium', 1130, 800, {role: 'line'}],
        ['Phalanx of Coenus', 'infantry', 'veteran', 'heavy', 975, 815, {weapon: 'spear', role: 'line'}],
        ['Phalanx of Perdiccas', 'infantry', 'veteran', 'heavy', 825, 830, {weapon: 'spear', role: 'line'}],
        ['Phalanx of Craterus', 'infantry', 'veteran', 'heavy', 675, 845, {weapon: 'spear', role: 'line'}],
        ['Thessalian cavalry', 'cavalry', 'veteran', 'heavy', 480, 860, {shock: true, role: 'wing'}],
        ['Agrianian javelins', 'archers', 'veteran', 'light', 1250, 715, {weapon: 'javelin', role: 'screen'}],
        ['Cretan archers', 'archers', 'veteran', 'light', 900, 745, {weapon: 'bow', role: 'screen'}],
        ['Greek mercenaries', 'infantry', 'regular', 'medium', 1180, 930, {weapon: 'spear', role: 'support', partner: 1}],
        ['Allied hoplites', 'infantry', 'regular', 'heavy', 760, 950, {weapon: 'spear', role: 'support', partner: 3}],
        ['Thracian foot', 'infantry', 'regular', 'light', 520, 950, {role: 'support', partner: 4}],
        ['Paeonian light horse', 'cavalry', 'regular', 'light', 1430, 860, {weapon: 'javelin', role: 'wing'}]
      ],
      [
        ['Bactrian cavalry', 'cavalry', 'regular', 'medium', 1420, 400, {role: 'wing'}],
        ['Scythian horse', 'cavalry', 'regular', 'light', 1570, 450, {weapon: 'javelin', role: 'wing'}],
        ['Scythed chariots', 'cavalry', 'levy', 'light', 1000, 520, {shock: true, role: 'wing', size: 0.45}],
        ['Persian Immortals', 'infantry', 'regular', 'medium', 1010, 400, {role: 'guard'}],
        ['Greek hoplites of Darius', 'infantry', 'veteran', 'heavy', 850, 400, {weapon: 'spear', role: 'guard'}],
        ['Royal kinsmen', 'cavalry', 'elite', 'heavy', 930, 300, {general: true, role: 'wall'}],
        ['Babylonian levy', 'infantry', 'levy', 'light', 660, 400, {role: 'line', after: 35, size: 1.2}],
        ['Median levy', 'infantry', 'levy', 'light', 1200, 400, {role: 'line', after: 35, size: 1.2}],
        ['Indian and Carian foot', 'infantry', 'levy', 'medium', 760, 300, {role: 'line', after: 60}],
        ['Armenian cavalry', 'cavalry', 'levy', 'medium', 430, 420, {role: 'wing'}],
        ['Cappadocian cavalry', 'cavalry', 'levy', 'medium', 280, 470, {role: 'wing'}],
        ['Mardian archers', 'archers', 'regular', 'light', 930, 480, {weapon: 'bow', role: 'screen'}]
      ]
    ],
    // Agincourt: Henry V's archers and men-at-arms in a muddy funnel between two woods.
    agincourt: [
      [
        ['Camoys’ men-at-arms', 'infantry', 'elite', 'heavy', 760, 790, {role: 'wall'}],
        ['King Henry’s battle', 'infantry', 'elite', 'heavy', 900, 790, {general: true, role: 'wall'}],
        ['York’s men-at-arms', 'infantry', 'elite', 'heavy', 1040, 790, {role: 'wall'}],
        ['Left-wing longbows', 'archers', 'veteran', 'light', 610, 760, {weapon: 'longbow', role: 'volley', stakes: true, size: 1.3}],
        ['Right-wing longbows', 'archers', 'veteran', 'light', 1190, 760, {weapon: 'longbow', role: 'volley', stakes: true, size: 1.3}],
        ['Erpingham’s archers', 'archers', 'elite', 'light', 830, 720, {weapon: 'longbow', role: 'volley', stakes: true}],
        ['Welsh archers', 'archers', 'veteran', 'light', 970, 720, {weapon: 'longbow', role: 'volley', stakes: true}],
        ['Cheshire archers', 'archers', 'veteran', 'light', 480, 705, {weapon: 'longbow', role: 'volley', stakes: true}],
        ['Lancashire archers', 'archers', 'veteran', 'light', 1320, 705, {weapon: 'longbow', role: 'volley', stakes: true}],
        ['Household knights', 'cavalry', 'veteran', 'heavy', 900, 905, {shock: true, role: 'support', partner: 1, size: 0.5}],
        ['Gascon men-at-arms', 'infantry', 'regular', 'heavy', 760, 880, {role: 'support', partner: 0, size: 0.7}],
        ['Baggage guard', 'infantry', 'levy', 'light', 1040, 880, {role: 'support', partner: 2, size: 0.6}]
      ],
      [
        ['Knights of Vendôme', 'cavalry', 'veteran', 'heavy', 650, 430, {shock: true, role: 'wing', size: 0.7}],
        ['Knights of Brabant', 'cavalry', 'veteran', 'heavy', 1150, 430, {shock: true, role: 'wing', size: 0.7}],
        ['The Constable’s battle', 'infantry', 'veteran', 'heavy', 900, 400, {general: true, role: 'line', after: 14}],
        ['Bourbon’s men-at-arms', 'infantry', 'veteran', 'heavy', 750, 400, {role: 'line', after: 14}],
        ['Orléans’ men-at-arms', 'infantry', 'veteran', 'heavy', 1050, 400, {role: 'line', after: 14}],
        ['Genoese crossbowmen', 'archers', 'regular', 'medium', 820, 320, {role: 'screen', after: 14}],
        ['French archers', 'archers', 'levy', 'light', 980, 320, {role: 'screen', after: 14}],
        ['Alençon’s battle', 'infantry', 'regular', 'heavy', 830, 240, {role: 'line', after: 95}],
        ['Bar’s battle', 'infantry', 'regular', 'heavy', 980, 240, {role: 'line', after: 95}],
        ['Men-at-arms of Nevers', 'infantry', 'regular', 'heavy', 680, 240, {role: 'line', after: 95}],
        ['Rearguard horse', 'cavalry', 'levy', 'medium', 1130, 160, {role: 'wing', after: 190}],
        ['Rearguard levy', 'infantry', 'levy', 'medium', 900, 150, {role: 'line', after: 190}]
      ]
    ],
    austerlitz: [
      [
        ['Light cavalry', 'cavalry', 'regular', 'light', 225, 925, {role: 'left'}],
        ['Saint-Hilaire’s division', 'infantry', 'veteran', 'medium', 860, 885, {role: 'strike'}],
        ['Vandamme’s division', 'infantry', 'veteran', 'medium', 1020, 885, {role: 'strike'}],
        ['Davout’s infantry', 'infantry', 'veteran', 'medium', 1262, 762, {role: 'right'}],
        ['Lannes’ infantry', 'infantry', 'veteran', 'medium', 690, 905, {role: 'strike'}],
        ['French cuirassiers', 'cavalry', 'veteran', 'heavy', 745, 1045, {shock: true, role: 'reserve'}],
        ['Imperial cavalry', 'cavalry', 'veteran', 'medium', 225, 830, {role: 'left'}],
        ['French voltigeurs', 'infantry', 'regular', 'light', 1440, 800, {size: 0.8, role: 'right'}],
        ['Imperial Guard', 'infantry', 'elite', 'heavy', 900, 1045, {general: true, role: 'guard'}],
        ['Bernadotte’s reserve', 'infantry', 'regular', 'medium', 1060, 1045, {role: 'guard'}],
        ['French artillery', 'artillery', 'veteran', 'light', 775, 812, {role: 'guns'}],
        ['French dragoons', 'cavalry', 'regular', 'medium', 1140, 992, {role: 'reserve'}]
      ],
      [
        ['Austrian cavalry', 'cavalry', 'regular', 'medium', 1530, 470, {role: 'column'}],
        ['Russian first column', 'infantry', 'regular', 'medium', 1260, 520, {role: 'column', stance: 'column'}],
        ['Russian second column', 'infantry', 'regular', 'medium', 1400, 440, {role: 'column', stance: 'column'}],
        ['Austrian infantry', 'infantry', 'regular', 'medium', 1130, 430, {role: 'column', stance: 'column'}],
        ['Allied center', 'infantry', 'regular', 'medium', 950, 455, {role: 'centre'}],
        ['Russian cavalry', 'cavalry', 'regular', 'medium', 420, 400, {role: 'right'}],
        ['Russian dragoons', 'cavalry', 'regular', 'medium', 570, 345, {role: 'right'}],
        ['Russian skirmishers', 'infantry', 'levy', 'light', 1300, 640, {role: 'column', size: 0.7}],
        ['Russian Guard', 'infantry', 'elite', 'heavy', 900, 250, {role: 'guard', general: true}],
        ['Allied reserve', 'infantry', 'levy', 'medium', 780, 400, {role: 'centre'}],
        ['Allied artillery', 'artillery', 'regular', 'light', 930, 560, {role: 'guns'}],
        ['Guard cavalry', 'cavalry', 'elite', 'heavy', 1070, 235, {role: 'guard', shock: true}]
      ]
    ],
    // Waterloo: Napoleon must break Wellington's ridge before the Prussians arrive from the east.
    waterloo: [
      [
        ['Reille’s corps', 'infantry', 'regular', 'medium', 560, 810, {role: 'line', after: 18}],
        ['D’Erlon’s first division', 'infantry', 'regular', 'medium', 1010, 830, {role: 'line', after: 18}],
        ['D’Erlon’s second division', 'infantry', 'regular', 'medium', 1170, 830, {role: 'line', after: 18}],
        ['Lobau’s corps', 'infantry', 'regular', 'medium', 1340, 900, {role: 'guard'}],
        ['Milhaud’s cuirassiers', 'cavalry', 'veteran', 'heavy', 760, 940, {shock: true, role: 'wing', after: 60}],
        ['Kellermann’s cuirassiers', 'cavalry', 'veteran', 'heavy', 1040, 940, {shock: true, role: 'wing', after: 60}],
        ['Grand battery', 'artillery', 'veteran', 'light', 960, 770, {role: 'guns'}],
        ['Guard artillery', 'artillery', 'veteran', 'light', 790, 790, {role: 'guns'}],
        ['Old Guard', 'infantry', 'elite', 'heavy', 900, 1045, {general: true, role: 'line', after: 120}],
        ['Middle Guard', 'infantry', 'elite', 'medium', 1050, 1045, {role: 'line', after: 100}],
        ['Young Guard', 'infantry', 'veteran', 'medium', 1250, 1020, {role: 'guard'}],
        ['Lancers of the Guard', 'cavalry', 'veteran', 'medium', 400, 910, {role: 'wing', after: 45}]
      ],
      [
        ['Foot Guards at Hougoumont', 'infantry', 'elite', 'medium', 520, 600, {role: 'wall', size: 0.7}],
        ['King’s German Legion', 'infantry', 'veteran', 'medium', 905, 548, {role: 'wall', size: 0.5}],
        ['Picton’s division', 'infantry', 'veteran', 'medium', 1130, 440, {role: 'guard'}],
        ['Alten’s division', 'infantry', 'regular', 'medium', 760, 440, {role: 'guard'}],
        ['Dutch-Belgian division', 'infantry', 'levy', 'medium', 1300, 450, {role: 'guard'}],
        ['Wellington’s reserve', 'infantry', 'elite', 'medium', 900, 330, {general: true, role: 'guard'}],
        ['Pirch’s Prussian corps', 'infantry', 'regular', 'medium', 1735, 640, {role: 'line', arrives: 215, angle: Math.PI}],
        ['Household Brigade', 'cavalry', 'veteran', 'heavy', 820, 330, {shock: true, role: 'guard'}],
        ['Union Brigade', 'cavalry', 'veteran', 'heavy', 1080, 330, {shock: true, role: 'guard'}],
        ['Allied artillery', 'artillery', 'veteran', 'light', 960, 470, {role: 'guns'}],
        ['Bülow’s Prussian corps', 'infantry', 'regular', 'medium', 1735, 880, {role: 'line', arrives: 150, angle: Math.PI, size: 1.3}],
        ['Prussian cavalry', 'cavalry', 'regular', 'medium', 1735, 760, {role: 'wing', arrives: 150, angle: Math.PI}]
      ]
    ]
  };

  const ERA = {cannae: 'ancient', gaugamela: 'ancient', hastings: 'medieval', agincourt: 'medieval', austerlitz: 'gunpowder', waterloo: 'gunpowder'};
  // Armies that stand to receive an attack ('wall', 'guard' and 'volley' roles), keyed by
  // battle and army, with the time at which they give up waiting and attack.
  const SALLY = {'agincourt:0': 75, 'waterloo:1': 235, 'gaugamela:1': 130};
  // Battles one army has to win by attacking, by roster order: if the day ends undecided, the other holds the field.
  const ASSAILANT = {agincourt: 1, waterloo: 0};

  // Ground worth fighting for. Taking it shakes the side that held it. `holder`
  // names the army in ROSTERS order, whichever of them the player commands.
  const OBJECTIVES = {
    hastings: {name: 'Senlac ridge', x: 900, y: 440, r: 210, holder: 1},
    austerlitz: {name: 'Pratzen Heights', x: 950, y: 520, r: 200, holder: 1},
    waterloo: {name: 'Mont-Saint-Jean ridge', x: 900, y: 420, r: 210, holder: 1}
  };

  function hashString(value) {
    let hash = 2166136261;
    for (let i = 0; i < value.length; i++) {
      hash ^= value.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
  }

  function describe(type, weapon, quality, armour) {
    const noun = type === 'artillery' ? 'artillery' :
      type === 'cavalry' ? (weapon === 'javelin' ? 'skirmish cavalry' : 'cavalry') :
        weapon === 'musket' ? (armour === 'light' ? 'light infantry' : 'line infantry') :
          weapon === 'bow' ? 'archers' : weapon === 'longbow' ? 'longbowmen' : weapon === 'sling' ? 'slingers' : weapon === 'javelin' ? 'skirmishers' :
            weapon === 'spear' ? 'spearmen' : 'infantry';
    const weight = type === 'artillery' || type === 'archers' || weapon === 'musket' || armour === 'medium' ? '' : armour + ' ';
    return QUALITY[quality].label + ' ' + weight + noun;
  }

  // Oriented footprint: `f*` is the facing axis (depth), the frontage runs across it.
  function box(f) {
    return {x: f.x, y: f.y, fx: Math.cos(f.angle), fy: Math.sin(f.angle), hd: f.depth / 2, hw: f.width / 2};
  }

  // Separating-axis test. `gap` is negative when the footprints overlap and
  // (nx, ny) points from b toward a along the axis of least overlap.
  function separation(a, b) {
    const dx = a.x - b.x, dy = a.y - b.y;
    let gap = -Infinity, nx = 0, ny = 0;
    for (let i = 0; i < 4; i++) {
      const source = i < 2 ? a : b;
      const ax = i % 2 ? -source.fy : source.fx, ay = i % 2 ? source.fx : source.fy;
      const reach = a.hd * Math.abs(a.fx * ax + a.fy * ay) + a.hw * Math.abs(-a.fy * ax + a.fx * ay) +
        b.hd * Math.abs(b.fx * ax + b.fy * ay) + b.hw * Math.abs(-b.fy * ax + b.fx * ay);
      const projection = dx * ax + dy * ay;
      const clear = Math.abs(projection) - reach;
      if (clear > gap) {
        gap = clear;
        const sign = projection < 0 ? -1 : 1;
        nx = ax * sign; ny = ay * sign;
      }
    }
    return {gap, nx, ny};
  }

  // Where `other` stands relative to `f`: about +1 when squarely ahead of its
  // front rank, about -1 when behind it, near 0 when level with its flank.
  // Judged by position, so a neighbour in the opposing line that overlaps a
  // corner still counts as a frontal opponent.
  function aspect(f, other) {
    const fx = Math.cos(f.angle), fy = Math.sin(f.angle);
    const ox = Math.cos(other.angle), oy = Math.sin(other.angle);
    const reach = f.depth / 2 + other.depth / 2 * Math.abs(ox * fx + oy * fy) + other.width / 2 * Math.abs(-oy * fx + ox * fy);
    return ((other.x - f.x) * fx + (other.y - f.y) * fy) / reach;
  }

  class BattleEngine {
    constructor(scenario = {}, total = 10000) {
      this.scenario = scenario;
      this.scenarioId = String(scenario.id || 'cannae').toLowerCase();
      this.time = 0;
      this.winner = null;
      this.formations = [];
      this.effects = [];
      this.events = [];
      this.timeLimit = 600;
      this.resultReason = null;
      this.collapsed = [false, false];
      this._effectId = 0;
      this._started = false;
      this._startStrength = [0, 0];
      this._guardReleased = false;
      // Which army in ROSTERS order the player commands. The player is always
      // team 0 (ids 0-11); choosing the other army swaps the two rosters.
      this.side = scenario.side === 1 ? 1 : 0;
      const army = team => team ^ this.side;
      // An army that deploys in the south faces north and retreats south.
      this._south = [army(0) === 0, army(1) === 0];
      this._plan = '';
      this.terrain = typeof global.FieldTerrain === 'function' ? new global.FieldTerrain(this.scenarioId) : {
        sample: () => ({type: 'plain', name: 'Open ground', blocked: false, speed: 1, cover: 0, elevation: 0}),
        findPath: (sx, sy, tx, ty) => [{x: tx, y: ty}],
        lineOfSight: () => true
      };
      this.seed = Number.isFinite(scenario.seed) ? scenario.seed >>> 0 : hashString(this.scenarioId);
      this.randomState = this.seed || 1;
      this.difficulty = DIFFICULTY[scenario.difficulty] ? scenario.difficulty : 'veteran';
      this._aiInterval = DIFFICULTY[this.difficulty].think;
      this._aiClock = 0;
      this.width = WIDTH;
      this.height = HEIGHT;
      // Morning fog shortens every weapon's reach until it lifts.
      this.fog = this.scenarioId === 'austerlitz' ? {until: 85} : null;
      const objective = OBJECTIVES[this.scenarioId];
      this.objective = objective ? {...objective, holder: objective.holder ^ this.side, progress: 0} : null;
      const size = Number.isFinite(+total) ? clamp(Math.floor(+total), 0, 100000) : 10000;
      const ratio = Number.isFinite(+scenario.ratio) ? clamp(+scenario.ratio, 0, 1) : 0.5;
      const firstSize = Math.round(size * ratio);
      const armySizes = [firstSize, size - firstSize];
      const sizes = [armySizes[army(0)], armySizes[army(1)]];
      this.friendlyInitial = sizes[0];
      this.enemyInitial = sizes[1];
      this._refPower = Math.pow(Math.max(1, size / 24), 0.2);
      const rosterId = ROSTERS[this.scenarioId] ? this.scenarioId : 'cannae';
      const roster = [ROSTERS[rosterId][army(0)], ROSTERS[rosterId][army(1)]];
      this._plan = rosterId + ':' + army(1);

      for (let team = 0; team < 2; team++) {
        const weights = roster[team].map(([, type, , , , , options]) => SIZE[type] * ((options && options.size) || 1));
        const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
        const allocations = weights.map(weight => Math.floor(sizes[team] * weight / weightSum));
        let remainder = sizes[team] - allocations.reduce((sum, n) => sum + n, 0);
        for (let i = 0; remainder > 0; i = (i + 1) % 12, remainder--) allocations[i]++;
        for (let index = 0; index < 12; index++) {
          const [name, type, quality, armour, startX, startY, options = {}] = roster[team][index];
          const initial = allocations[index];
          let x = startX, y = startY;
          if (this.terrain.sample(x, y).blocked) {
            const spawn = this._nearestGround(x, y);
            x = spawn.x; y = spawn.y;
          }
          const era = ERA[rosterId];
          const weapon = options.weapon || (type === 'artillery' ? 'cannon' :
            era === 'gunpowder' && type !== 'cavalry' ? 'musket' :
              type === 'archers' ? (era === 'ancient' ? 'sling' : 'bow') : type === 'cavalry' ? 'lance' : 'sword');
          const profile = WEAPONS[weapon] || {range: 0, ammo: 0, reload: 0};
          const scale = clamp(Math.sqrt(options.size || 1), 0.82, 1.18);
          const baseWidth = (type === 'cavalry' ? 124 : 142) * scale;
          const baseDepth = (type === 'cavalry' ? 66 : 58) * scale;
          const angle = Number.isFinite(options.angle) ? options.angle : this._south[team] ? NORTH : SOUTH;
          const enemySkill = team === 1 ? DIFFICULTY[this.difficulty].skill : 1;
          const formation = {
            id: team * 12 + index,
            team, name, type, quality, armour, x, y, angle,
            label: describe(type, weapon, quality, armour),
            general: !!options.general,
            width: baseWidth, depth: baseDepth,
            initial, count: initial,
            morale: initial ? 100 : 0,
            fatigue: 0, cohesion: initial ? 100 : 0,
            weapon, range: profile.range, ammo: profile.ammo, maxAmmo: profile.ammo,
            reload: 0, reloadDuration: profile.reload,
            terrain: 'Open ground', terrainType: 'plain', cover: 0, elevation: 0,
            momentum: 0,
            status: initial ? 'holding' : 'defeated',
            targetX: x, targetY: y, targetId: null,
            stance: 'line',
            speed: (type === 'cavalry' ? 56 : type === 'artillery' ? 18 : type === 'archers' ? 35 : 30) * ARMOUR[armour].speed,
            command: 'hold',
            kills: 0,
            chargeTime: 0,
            combatTargetId: null,
            engaged: false, flanked: 0, foeAngle: null,
            fled: false, rallied: false,
            // Reinforcements: off the field until `arrives` seconds have passed.
            away: options.arrives > 0, arrives: options.arrives > 0 ? options.arrives : 0,
            // Stakes stay where they were planted; `staked` says whether the formation still stands behind them.
            stakes: !!options.stakes, staked: !!options.stakes, stakeX: x, stakeY: y, stakeAngle: angle,
            _after: options.after > 0 ? options.after : 0,
            _lossFraction: 0,
            _killFraction: 0,
            _path: [], _pathClock: 0, _plannedX: NaN, _plannedY: NaN,
            _orders: [], _faceAngle: NaN, _chase: false, _stuck: 0, _spent: false,
            _moved: 0, _impactClock: 0, _underFire: 0, _safe: 0, _fireTime: 0,
            _skill: (0.94 + this.random() * 0.12) * enemySkill,
            _q: QUALITY[quality], _a: ARMOUR[armour],
            _shock: !!options.shock, _impetuous: !!options.impetuous,
            _role: options.role || null,
            _partner: Number.isInteger(options.partner) ? team * 12 + options.partner : null,
            _homeX: x, _homeY: y, _homeAngle: angle,
            _baseWidth: baseWidth, _baseDepth: baseDepth,
            _lastFoeId: null, _lastFoeTime: -Infinity, _pursue: null, _cooldown: 0, _evade: 0,
            _committed: false, _resting: false
          };
          if (options.stance) this._setStance(formation, options.stance, true);
          this._sampleFormation(formation);
          this.formations.push(formation);
        }
      }
      this._contactList = this.formations.map(() => []);
      this.deployment = this._deploymentZone();
      this._checkWinner();
    }

    // ---- Deployment -------------------------------------------------------

    // The ground the player may arrange formations on before the first step:
    // the army's starting area with room behind it and to the sides, kept
    // clear of the opposing line.
    _deploymentZone() {
      const mine = this.formations.filter(f => f.team === 0 && f.count > 0 && !f.away);
      const foes = this.formations.filter(f => f.team === 1 && f.count > 0 && !f.away);
      if (!mine.length) return null;
      const south = this._south[0];
      const ys = mine.map(f => f.y), xs = mine.map(f => f.x);
      const front = south ? Math.min(...ys) : Math.max(...ys), rear = south ? Math.max(...ys) : Math.min(...ys);
      const foeFront = foes.length ? (south ? Math.max(...foes.map(f => f.y)) : Math.min(...foes.map(f => f.y))) : front;
      const advance = clamp(Math.abs(foeFront - front) - 190, 0, 60);
      const y0 = south ? front - advance : Math.max(50, rear - 160);
      const y1 = south ? Math.min(HEIGHT - 50, rear + 160) : front + advance;
      return {x0: Math.max(55, Math.min(...xs) - 260), x1: Math.min(WIDTH - 55, Math.max(...xs) + 260), y0, y1};
    }

    get deploying() { return !this._started && !this.winner; }

    // Why a set of placements [{id, x, y, angle?}] cannot be made, or '' if it can:
    // 'late' once the battle has begun, 'zone', 'water', or 'overlap'.
    deployProblem(placements) {
      if (!this.deploying || !this.deployment) return 'late';
      const zone = this.deployment, moved = new Map();
      for (const p of placements || []) {
        const f = this.formations[p.id];
        if (!f || f.team !== 0 || !(f.count > 0) || f.away || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return 'zone';
        if (p.x < zone.x0 || p.x > zone.x1 || p.y < zone.y0 || p.y > zone.y1) return 'zone';
        if (this.terrain.sample(p.x, p.y).blocked) return 'water';
        moved.set(f.id, {...f, x: p.x, y: p.y, angle: Number.isFinite(p.angle) ? p.angle : f.angle});
      }
      // Formations that start side by side may stay that way, but no move may close a gap further.
      for (const a of moved.values()) {
        for (const other of this.formations) {
          if (other.id === a.id || other.team !== 0 || !(other.count > 0) || other.away) continue;
          const gap = separation(box(a), box(moved.get(other.id) || other)).gap;
          if (gap < 2 && gap < separation(box(this.formations[a.id]), box(other)).gap - .01) return 'overlap';
        }
      }
      return '';
    }

    // Place formations before the battle starts. All of them move, or none does.
    deploy(placements) {
      const problem = this.deployProblem(placements);
      if (problem) return problem;
      for (const p of placements) {
        const f = this.formations[p.id];
        f.x = p.x; f.y = p.y;
        if (Number.isFinite(p.angle)) f.angle = wrap(p.angle);
        f.targetX = f.x; f.targetY = f.y; f.targetId = null; f.command = 'hold';
        f._orders = []; f._path = []; f._faceAngle = NaN; f._plannedX = NaN; f._plannedY = NaN; f._chase = false;
        f._homeX = f.x; f._homeY = f.y; f._homeAngle = f.angle;
        f.stakeX = f.x; f.stakeY = f.y; f.stakeAngle = f.angle;
        this._sampleFormation(f);
      }
      return '';
    }

    random() {
      let t = this.randomState += 0x6D2B79F5;
      t = Math.imul(t ^ t >>> 15, t | 1);
      t ^= t + Math.imul(t ^ t >>> 7, t | 61);
      this.randomState >>>= 0;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    }

    _nearestGround(x, y) {
      for (let radius = 0; radius <= 240; radius += 12) {
        for (let angle = 0; angle < TAU; angle += Math.PI / 8) {
          const px = clamp(x + Math.cos(angle) * radius, 20, WIDTH - 20);
          const py = clamp(y + Math.sin(angle) * radius, 20, HEIGHT - 20);
          if (!this.terrain.sample(px, py).blocked) return {x: px, y: py};
        }
      }
      return {x, y};
    }

    _sampleFormation(f) {
      const terrain = this.terrain.sample(f.x, f.y);
      f.terrain = terrain.name;
      f.terrainType = terrain.type;
      f.cover = terrain.cover;
      f.elevation = terrain.elevation;
      return terrain;
    }

    _clearPath(ax, ay, bx, by) {
      if (typeof this.terrain.canTraverse === 'function') return this.terrain.canTraverse(ax, ay, bx, by);
      if (typeof this.terrain._traversable === 'function') return this.terrain._traversable(ax, ay, bx, by);
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / 10));
      for (let i = 1; i <= steps; i++) {
        if (this.terrain.sample(ax + (bx - ax) * i / steps, ay + (by - ay) * i / steps).blocked) return false;
      }
      return true;
    }

    _planPath(f) {
      f._path = this._clearPath(f.x, f.y, f.targetX, f.targetY) ? [{x: f.targetX, y: f.targetY}] :
        this.terrain.findPath(f.x, f.y, f.targetX, f.targetY).map(p => ({x: p.x, y: p.y}));
      f._plannedX = f.targetX;
      f._plannedY = f.targetY;
      f._pathClock = 1.2;
      if (f.command === 'move' && f._path.length) {
        const endpoint = f._path[f._path.length - 1];
        f.targetX = endpoint.x; f.targetY = endpoint.y;
      }
    }

    // `forced` moves (shoves, separation) do not count as marching.
    _position(f, x, y, forced = false) {
      x = clamp(x, 15, WIDTH - 15); y = clamp(y, 15, HEIGHT - 15);
      if (!this._clearPath(f.x, f.y, x, y)) return false;
      if (!forced) f._moved += Math.hypot(x - f.x, y - f.y);
      f.x = x; f.y = y;
      return true;
    }

    _turn(f, angle, dt, rate) {
      if (!Number.isFinite(angle)) return 0;
      const turn = wrap(angle - f.angle);
      f.angle = wrap(f.angle + clamp(turn, -rate * dt, rate * dt));
      return turn;
    }

    // 1 in clear air; lower while fog limits how far anyone can see to shoot.
    _rangeFactor() {
      if (!this.fog) return 1;
      return 0.55 + 0.45 * smooth((this.time - this.fog.until * 0.45) / (this.fog.until * 0.55));
    }

    _friendlyObstruction(f, target) {
      const dx = target.x - f.x, dy = target.y - f.y;
      const lengthSquared = dx * dx + dy * dy;
      if (!lengthSquared) return false;
      const arcing = !!WEAPONS[f.weapon] && WEAPONS[f.weapon].effect === 'arrow';
      for (const ally of this.formations) {
        if (ally === f || ally.team !== f.team || !viable(ally)) continue;
        const projection = ((ally.x - f.x) * dx + (ally.y - f.y) * dy) / lengthSquared;
        if (projection < 0.04 || projection > 0.94) continue;
        // Arcing missiles clear distant friendly ranks; firearms need an open lane.
        if (arcing && projection * Math.sqrt(lengthSquared) > 85) continue;
        const separationFromLane = Math.hypot(ally.x - f.x - projection * dx, ally.y - f.y - projection * dy);
        if (separationFromLane < Math.min(ally.width, ally.depth) * 0.45 + 8) return true;
      }
      return false;
    }

    _firingArc(f) {
      return f.stance === 'square' ? Math.PI : (WEAPONS[f.weapon] || {arc: 1.05}).arc;
    }

    _inReach(f, target) {
      return f.range > 0 && distance(f, target) <= f.range * this._rangeFactor() &&
        this.terrain.lineOfSight(f.x, f.y, target.x, target.y) && !this._friendlyObstruction(f, target);
    }

    _canFire(f, target) {
      if (!f.range || f.ammo <= 0) return false;
      const bearing = Math.atan2(target.y - f.y, target.x - f.x);
      return angleDistance(bearing, f.angle) <= this._firingArc(f) && this._inReach(f, target);
    }

    _emit(type, f, target, life, extra) {
      this.effects.push({
        id: ++this._effectId, type, x: f.x, y: f.y, tx: target.x, ty: target.y, time: this.time, life,
        team: f.team, w: f.width, a: f.angle, tw: target.width || 0, ...extra
      });
    }

    _event(type, f, extra) {
      this.events.push({time: this.time, type, team: f ? f.team : null, id: f ? f.id : null, name: f ? f.name : null, ...extra});
      if (this.events.length > 400) this.events.splice(0, this.events.length - 400);
    }

    _selected(ids) {
      const selected = new Set(Array.isArray(ids) ? ids : [ids]);
      return this.formations.filter(f => f.team === 0 && selected.has(f.id) && viable(f));
    }

    _beginOrder(f, order) {
      const target = order.targetId === null || order.targetId === undefined ? null : this.formations[order.targetId];
      f.targetX = order.x; f.targetY = order.y;
      f.targetId = target ? target.id : null;
      f.command = target ? 'attack' : 'move';
      f.status = 'moving';
      f.chargeTime = 0;
      f._chase = !!target && target.status === 'routing';
      f._faceAngle = Number.isFinite(order.facing) ? order.facing : NaN;
      f._pathClock = 0; f._path = []; f._plannedX = NaN; f._stuck = 0;
    }

    _nextOrder(f) {
      const next = f._orders.shift();
      if (next) { this._beginOrder(f, next); return; }
      f.command = 'hold';
      f.status = 'holding';
      f.targetId = null;
      f.targetX = f.x; f.targetY = f.y;
      f._chase = false;
    }

    // options.queue adds a waypoint after the current orders;
    // options.facing is the direction to face on arrival.
    order(ids, x, y, targetId = null, options = {}) {
      if (this.winner || !Number.isFinite(x) || !Number.isFinite(y)) return;
      const selected = this._selected(ids);
      if (!selected.length) return;
      const target = this.formations.find(f => f.id === targetId && f.team === 1 && present(f));
      const centerX = selected.reduce((sum, f) => sum + f.x, 0) / selected.length;
      const centerY = selected.reduce((sum, f) => sum + f.y, 0) / selected.length;
      const spreadX = Math.max(1, ...selected.map(f => Math.abs(f.x - centerX)));
      const spreadY = Math.max(1, ...selected.map(f => Math.abs(f.y - centerY)));
      const scale = Math.min(1, 450 / spreadX, 180 / spreadY);
      const facing = Number.isFinite(options.facing) ? options.facing : NaN;
      // A group told to face a new way wheels as one body around its centre.
      let rotation = 0;
      if (Number.isFinite(facing) && selected.length > 1) {
        const meanX = selected.reduce((sum, f) => sum + Math.cos(f.angle), 0);
        const meanY = selected.reduce((sum, f) => sum + Math.sin(f.angle), 0);
        rotation = wrap(facing - Math.atan2(meanY, meanX));
      }
      const cos = Math.cos(rotation), sin = Math.sin(rotation);
      for (const f of selected) {
        const ox = (f.x - centerX) * scale, oy = (f.y - centerY) * scale;
        const order = {
          x: clamp(x + ox * cos - oy * sin, 65, WIDTH - 65),
          y: clamp(y + ox * sin + oy * cos, 65, HEIGHT - 65),
          targetId: target ? target.id : null,
          facing
        };
        if (options.queue && f.command !== 'hold' && f.command !== 'charge') f._orders.push(order);
        else { f._orders = []; this._beginOrder(f, order); }
      }
    }

    hold(ids) {
      for (const f of this._selected(ids)) {
        f.targetX = f.x;
        f.targetY = f.y;
        f.targetId = null;
        f.command = 'hold';
        f.status = 'holding';
        f.chargeTime = 0;
        f._orders = []; f._faceAngle = NaN; f._chase = false;
        f._path = []; f.momentum = 0;
      }
    }

    // Turn in place, or set the facing a marching formation takes on arrival.
    face(ids, angle) {
      if (this.winner || !Number.isFinite(angle)) return;
      for (const f of this._selected(ids)) {
        if (f._orders.length) f._orders[f._orders.length - 1].facing = angle;
        else f._faceAngle = angle;
      }
    }

    charge(ids) {
      if (this.winner) return;
      for (const f of this._selected(ids)) {
        const enemy = this._nearest(f);
        if (!enemy) continue;
        f.targetId = enemy.id;
        f.targetX = enemy.x;
        f.targetY = enemy.y;
        f.command = f.type === 'artillery' ? 'attack' : 'charge';
        f.status = f.type === 'artillery' ? 'moving' : 'charging';
        f.chargeTime = f.type === 'artillery' ? 0 : 1;
        f._orders = []; f._faceAngle = NaN; f._chase = false;
        f._pathClock = 0; f._path = []; f._plannedX = NaN;
      }
    }

    _canTake(f, stance) {
      if (stance === 'square') return f.weapon === 'musket';
      if (stance === 'shieldwall') return f.type === 'infantry' && (f.weapon === 'sword' || f.weapon === 'spear');
      return stance === 'line' || stance === 'column';
    }

    _setStance(f, stance, free = false) {
      if (!this._canTake(f, stance)) return false;
      if (f.stance !== stance && !free) f.cohesion = Math.max(30, f.cohesion - 8);
      f.stance = stance;
      if (stance === 'square') {
        f.width = f.depth = Math.sqrt(f._baseWidth * f._baseDepth);
      } else if (stance === 'column') {
        f.width = f._baseWidth * 0.5;
        f.depth = f._baseDepth * 2;
      } else if (stance === 'shieldwall') {
        f.width = f._baseWidth * 0.94;
        f.depth = f._baseDepth;
      } else {
        f.width = f._baseWidth;
        f.depth = f._baseDepth;
      }
      return true;
    }

    setFormation(ids, stance) {
      if (!['line', 'column', 'square', 'shieldwall'].includes(stance)) return;
      // Forming up before the battle costs no order; changing under way does.
      for (const f of this._selected(ids)) this._setStance(f, stance, !this._started);
    }

    _nearest(f) {
      let result = null;
      let best = Infinity;
      for (const enemy of this.formations) {
        if (enemy.team === f.team || !viable(enemy)) continue;
        const d = distance(f, enemy);
        if (d < best) { result = enemy; best = d; }
      }
      return result;
    }

    // ---- Opposing command -------------------------------------------------

    _aiAttack(f, target, charge = false, chase = false) {
      f.targetId = target.id;
      f.targetX = target.x;
      f.targetY = target.y;
      f.command = charge && f.type !== 'artillery' && f.fatigue < 72 ? 'charge' : 'attack';
      f._chase = chase || target.status === 'routing';
      f._faceAngle = NaN;
    }

    _aiMove(f, x, y, facing = NaN) {
      x = clamp(x, 40, WIDTH - 40); y = clamp(y, 40, HEIGHT - 40);
      if (this.terrain.sample(x, y).blocked) { const ground = this._nearestGround(x, y); x = ground.x; y = ground.y; }
      f.targetId = null;
      f.targetX = x; f.targetY = y;
      f.command = 'move';
      f._chase = false;
      f._faceAngle = facing;
    }

    _aiHold(f, facing = NaN) {
      f.targetId = null;
      f.targetX = f.x; f.targetY = f.y;
      f.command = 'hold';
      f._chase = false;
      if (Number.isFinite(facing)) f._faceAngle = facing;
    }

    // Musket infantry closes into square when horsemen bear down on it.
    _aiSquare(f, foes) {
      if (f.engaged) return;
      let horse = Infinity, foot = Infinity;
      for (const e of foes) {
        const d = distance(f, e);
        if (e.type === 'cavalry') horse = Math.min(horse, d); else if (e.type === 'infantry') foot = Math.min(foot, d);
      }
      if (f.stance !== 'square' && horse < 175 && foot > 190) this._setStance(f, 'square');
      else if (f.stance === 'square' && horse > 290) this._setStance(f, 'line');
    }

    // Line infantry: pick the enemy ahead, keep the line dressed, then close.
    _aiAdvance(f, foes, front, bias) {
      let best = null, score = Infinity;
      for (const e of foes) {
        const d = distance(f, e);
        let s = d + Math.abs(e.x - f.x) * 0.9 + (bias ? bias(e) : 0);
        if (e.type === 'cavalry' && d > 160) s += 260;
        if (s < score) { score = s; best = e; }
      }
      if (!best) return;
      const near = distance(f, best);
      if (f.stance === 'column' && near < 300) this._setStance(f, 'line');
      // Whoever has got ahead of the rest of the line waits for it.
      const lead = (f.y - front) * (this._south[f.team] ? -1 : 1);
      if (Number.isFinite(front) && !f.engaged && near > 185 && lead > 40) { this._aiHold(f); return; }
      const firing = f.weapon === 'musket' && f.ammo > 0 && f.stance !== 'square';
      if (firing) f._fireTime = near < f.range ? f._fireTime + this._aiInterval : 0;
      const close = !firing || best.morale < 50 || best.cohesion < 45 || f.ammo <= f.maxAmmo * 0.3 ||
        best.type === 'artillery' || f._fireTime > 38;
      this._aiAttack(f, best, close && (firing || near < 135));
    }

    // Second line: follow a front-line partner and step in where it gives way.
    _aiSupport(f, foes) {
      const partner = f._partner === null ? null : this.formations[f._partner];
      const partnerDown = !partner || !viable(partner) || partner.morale < 48;
      let threat = null, threatDistance = Infinity;
      for (const e of foes) {
        const d = distance(f, e);
        if (d < threatDistance) { threat = e; threatDistance = d; }
      }
      const flankThreat = threat && threatDistance < 165 && (!partner || !viable(partner) || threatDistance < distance(partner, threat) + 15);
      if (partner && viable(partner) && partner.flanked && partner.combatTargetId !== null) {
        const flanker = this._contactList[partner.id].find(c => viable(c.o) && c.o.id !== partner.combatTargetId);
        if (flanker) { this._aiAttack(f, flanker.o, true); return; }
      }
      if (f._committed || partnerDown || flankThreat || this.time > 170) {
        f._committed = f._committed || partnerDown || this.time > 170;
        if (flankThreat) this._aiAttack(f, threat, threatDistance < 135);
        else this._aiAdvance(f, foes, NaN);
        return;
      }
      const bx = partner.x - Math.cos(partner.angle) * 92, by = partner.y - Math.sin(partner.angle) * 92;
      if (Math.hypot(f.x - bx, f.y - by) > 22) this._aiMove(f, bx, by, partner.angle);
      else this._aiHold(f, partner.angle);
    }

    // Cavalry: beat the enemy horse, ride down shooters, then take pinned
    // infantry from the side or rear instead of the front.
    _aiHunt(f, foes, bias) {
      if (f.engaged && f.morale > 32) {
        const current = this.formations[f.combatTargetId];
        if (current && viable(current)) { this._aiAttack(f, current, false); return; }
      }
      if (f._resting) {
        if (f.fatigue < 42 && f.morale > 48) f._resting = false;
        else {
          if (Math.hypot(f.x - f._homeX, f.y - f._homeY) > 30) this._aiMove(f, f._homeX, f._homeY, f._homeAngle);
          else this._aiHold(f, f._homeAngle);
          return;
        }
      } else if (!f.engaged && (f.fatigue > 80 || f.morale < 36)) { f._resting = true; return; }
      let best = null, score = Infinity, bestSide = 0;
      for (const e of foes) {
        const d = distance(f, e);
        let s = d + (bias ? bias(e) : 0), side = 0;
        if (e.type === 'cavalry') s -= 150;
        else if (e.type === 'archers' || e.type === 'artillery') {
          // Shooters are easy prey unless formed infantry stands close by them.
          const covered = foes.some(o => o.type === 'infantry' && Math.hypot(o.x - e.x, o.y - e.y) < 165);
          s += covered ? 120 : -210;
        } else {
          const cos = Math.cos(e.angle), sin = Math.sin(e.angle);
          const ahead = (f.x - e.x) * cos + (f.y - e.y) * sin;
          const across = -(f.x - e.x) * sin + (f.y - e.y) * cos;
          if (e.stance === 'square') s += 520;
          if (e.weapon === 'spear' || e.stance === 'shieldwall' || planted(e)) s += 50;
          s += e.engaged ? -110 : 70;
          if (ahead > -12) {
            // In front of formed infantry: look for an open end to ride around.
            const prefer = across >= 0 ? 1 : -1;
            for (const candidate of [prefer, -prefer]) {
              const px = e.x - sin * candidate * (e.width / 2 + 120), py = e.y + cos * candidate * (e.width / 2 + 120);
              if (px < 50 || py < 50 || px > WIDTH - 50 || py > HEIGHT - 50 || this.terrain.sample(px, py).blocked) continue;
              if (foes.some(other => other !== e && Math.hypot(other.x - px, other.y - py) < 105)) continue;
              side = candidate; break;
            }
            s += side ? (side === prefer ? 40 : 150) : 260;
          }
        }
        if (s < score) { score = s; best = e; bestSide = side; }
      }
      if (!best) return;
      const d = distance(f, best);
      if (bestSide && d > 110) {
        const cos = Math.cos(best.angle), sin = Math.sin(best.angle);
        const across = -(f.x - best.x) * sin + (f.y - best.y) * cos;
        const ahead = (f.x - best.x) * cos + (f.y - best.y) * sin;
        // Swing wide until level with the target's flank, then turn in.
        if (ahead > 25 || Math.abs(across) < best.width / 2 + 40) {
          this._aiMove(f, best.x - sin * bestSide * (best.width / 2 + 135) - cos * 45,
            best.y + cos * bestSide * (best.width / 2 + 135) - sin * 45);
          return;
        }
      }
      // Fresh, formed infantry that nobody is fighting will see horsemen off.
      // Stand off its flank until friendly foot pins it, or until it weakens.
      const formed = best.type === 'infantry' && !best.engaged && best.morale > 50 && best.cohesion > 50;
      if (formed && d > 120 && this.time < 300 &&
        this.formations.some(m => m.team === f.team && m.type === 'infantry' && viable(m))) {
        if (d > 250) {
          const away = Math.atan2(f.y - best.y, f.x - best.x);
          this._aiMove(f, best.x + Math.cos(away) * 215, best.y + Math.sin(away) * 215, away + Math.PI);
        } else this._aiHold(f, Math.atan2(best.y - f.y, best.x - f.x));
        return;
      }
      this._aiAttack(f, best, d < 320);
    }

    // Shooters keep their distance and fall back behind friendly infantry.
    _aiSkirmish(f, foes, mine) {
      let threat = null, threatDistance = Infinity;
      for (const e of foes) {
        const d = distance(f, e);
        if (d < threatDistance) { threat = e; threatDistance = d; }
      }
      if (!threat) return;
      const spent = f.ammo <= 0;
      if (!f.engaged && (spent || threatDistance < 118)) {
        let anchor = null, anchorDistance = Infinity;
        for (const ally of mine) {
          if (ally === f || ally.type !== 'infantry') continue;
          const d = distance(f, ally);
          if (d < anchorDistance) { anchor = ally; anchorDistance = d; }
        }
        const tx = anchor ? anchor.x - Math.cos(anchor.angle) * (anchor.depth / 2 + 78) : f._homeX;
        const ty = anchor ? anchor.y - Math.sin(anchor.angle) * (anchor.depth / 2 + 78) : f._homeY;
        if (Math.hypot(f.x - tx, f.y - ty) > 20) {
          this._aiMove(f, tx, ty, anchor ? anchor.angle : f._homeAngle);
          f._evade = this.time + 2.2;
          return;
        }
        if (spent) { this._aiHold(f, anchor ? anchor.angle : f._homeAngle); return; }
      }
      this._aiAttack(f, threat, false);
    }

    // Defenders: keep a place in the line, strike what comes near, come back.
    _aiGuard(f, foes, everyone, options) {
      const fromHome = Math.hypot(f.x - f._homeX, f.y - f._homeY);
      if (f._pursue) {
        const prey = this.formations[f._pursue.id];
        const done = !prey || !present(prey) || this.time > f._pursue.until || fromHome > options.leash || f.morale < 45;
        if (!done) { this._aiAttack(f, prey, true, true); return; }
        f._pursue = null; f._cooldown = this.time + 14;
      }
      if (f.engaged) { this._aiHold(f); return; }
      if (f._impetuous && f.morale > 55 && this.time > f._cooldown) {
        // Levies break ranks to chase an enemy that runs, or seems to.
        for (const e of everyone) {
          if (distance(f, e) > 235) continue;
          const fleeing = e.status === 'routing';
          const sinceContact = this.time - f._lastFoeTime;
          const feigned = f._lastFoeId === e.id && sinceContact > 0.8 && sinceContact < 7 && e.command === 'move';
          if ((fleeing || feigned) && this.random() < 0.45) {
            f._pursue = {id: e.id, until: this.time + 26};
            if (f.stance === 'shieldwall') this._setStance(f, 'line', true);
            this._aiAttack(f, e, true, true);
            return;
          }
        }
      }
      if (options.react) {
        let threat = null, threatDistance = options.react;
        for (const e of foes) {
          const d = distance(f, e);
          if (d < threatDistance && Math.hypot(e.x - f._homeX, e.y - f._homeY) < options.leash) { threat = e; threatDistance = d; }
        }
        if (threat) {
          if (f.stance === 'shieldwall') this._setStance(f, 'line', true);
          this._aiAttack(f, threat, threatDistance < 130);
          return;
        }
      }
      if (fromHome > 14) {
        if (f.stance === 'shieldwall') this._setStance(f, 'line', true);
        this._aiMove(f, f._homeX, f._homeY, f._homeAngle);
        return;
      }
      if (options.wall && f.stance !== 'shieldwall') this._setStance(f, 'shieldwall', true);
      this._aiHold(f, f._homeAngle);
    }

    _ai() {
      const mine = [], foes = [], everyone = [];
      for (const f of this.formations) {
        if (f.team === 1) { if (viable(f)) mine.push(f); }
        else if (present(f)) { everyone.push(f); if (viable(f)) foes.push(f); }
      }
      if (!mine.length || !foes.length) return;
      let front = 0, lines = 0;
      // The line dresses on the formations already advancing, not on waves still waiting their turn.
      for (const f of mine) if (f._role === 'line' && !f.engaged && !(f._after > this.time)) { front += f.y; lines++; }
      front = lines > 1 ? front / lines : NaN;
      const plan = this._plan;
      const pinned = mine.some(f => f.engaged && f.type === 'infantry');
      // An army that stands to receive comes out once the hour is late or the attacker is spent.
      let foeStrength = 0;
      for (const f of foes) foeStrength += f.count;
      const sally = SALLY[plan] != null && (this.time > SALLY[plan] || foeStrength < this._startStrength[0] * 0.45);

      if (plan === 'hastings:1') {
        // A reserve steps into any gap torn in the shield wall.
        for (const fallen of this.formations) {
          if (fallen.team !== 1 || fallen._role !== 'wall' || viable(fallen) || fallen._replaced) continue;
          let reserve = null, best = Infinity;
          for (const f of mine) {
            if (f._role !== 'support' || f.general || f.engaged) continue;
            const d = Math.hypot(f.x - fallen._homeX, f.y - fallen._homeY);
            if (d < best) { best = d; reserve = f; }
          }
          if (!reserve) break;
          fallen._replaced = true;
          reserve._role = 'wall'; reserve._homeX = fallen._homeX; reserve._homeY = fallen._homeY;
        }
      }
      if (plan === 'austerlitz:1' && !this._guardReleased) {
        const heights = this.objective || {x: 950, y: 520};
        const centre = mine.filter(f => f._role === 'centre');
        const pressed = foes.some(e => Math.hypot(e.x - heights.x, e.y - heights.y) < 250);
        const shaken = !centre.length || centre.some(f => f.morale < 58);
        if (pressed || shaken || this.time > 170) this._guardReleased = true;
      }
      if (plan === 'austerlitz:0' && !this._guardReleased) {
        // The French reserve goes in once the attack on the heights is hard pressed.
        const strike = mine.filter(f => f._role === 'strike');
        if (strike.length < 3 || strike.some(f => f.morale < 55) || this.time > 180) this._guardReleased = true;
      }

      for (const f of mine) {
        if (f._after > this.time && foes.some(e => distance(f, e) < 270)) f._after = 0;
        if (f.weapon === 'musket' && f.type === 'infantry') this._aiSquare(f, foes);
        if (f._evade > this.time) continue;
        const role = f._role;
        if (plan === 'cannae:0') {
          // Hannibal: let the legions come on, hold them, and close in from the wings.
          const patience = this.time > 100;
          if (f.type === 'cavalry') this._aiHunt(f, foes);
          else if (role === 'screen') this._aiSkirmish(f, foes, mine);
          else if (role === 'centre') {
            if (patience) this._aiAdvance(f, foes, NaN); else this._aiGuard(f, foes, everyone, {wall: true, leash: 230});
          } else if (role === 'flank') {
            if (pinned || patience) this._aiAdvance(f, foes, NaN, e => e.engaged ? -90 : 45);
            else this._aiGuard(f, foes, everyone, {react: 170, leash: 240});
          } else if (role === 'support') this._aiSupport(f, foes);
          else this._aiAdvance(f, foes, NaN);
        } else if (plan === 'hastings:0') {
          // William: arrows first, then the foot, with the knights working round the ends.
          if (role === 'screen') this._aiSkirmish(f, foes, mine);
          else if (role === 'line') {
            if (this.time < 30) this._aiHold(f, f._homeAngle); else this._aiAdvance(f, foes, front);
          } else if (role === 'wing') {
            if (this.time < 60) this._aiHold(f, f._homeAngle); else this._aiHunt(f, foes);
          } else if (role === 'reserve') {
            const line = mine.filter(m => m._role === 'line');
            if (this.time > 150 || line.length < 4 || line.some(m => m.morale < 45)) this._aiHunt(f, foes);
            else this._aiGuard(f, foes, everyone, {react: 150, leash: 260});
          } else this._aiHold(f, f._homeAngle);
        } else if (plan === 'austerlitz:0') {
          // Napoleon: hold the right, storm the heights as the fog lifts, keep the Guard back.
          const heights = this.objective || {x: 950, y: 520};
          const near = e => Math.hypot(e.x - heights.x, e.y - heights.y) * 0.8;
          const launched = this.time > 58;
          if (role === 'right') this._aiGuard(f, foes, everyone, {react: 215, leash: 250});
          else if (role === 'strike') {
            if (launched) this._aiAdvance(f, foes, NaN, near); else this._aiGuard(f, foes, everyone, {react: 200, leash: 220});
          } else if (role === 'left') this._aiHunt(f, foes, e => Math.max(0, e.x - 760) * 0.8);
          else if (role === 'reserve') {
            if (this.time > 95 || this._guardReleased) this._aiHunt(f, foes, near); else this._aiGuard(f, foes, everyone, {react: 190, leash: 260});
          } else if (role === 'guard') {
            if (this._guardReleased) this._aiAdvance(f, foes, NaN, near); else this._aiGuard(f, foes, everyone, {react: 160, leash: 220});
          } else this._aiHold(f, f._homeAngle);
        } else if (plan === 'hastings:1') {
          if (role === 'wall') this._aiGuard(f, foes, everyone, {wall: true, leash: 330});
          else if (role === 'support') this._aiGuard(f, foes, everyone, {react: f.general ? 150 : 200, leash: 300});
          else this._aiHold(f, f._homeAngle);
        } else if (plan === 'austerlitz:1') {
          const heights = this.objective || {x: 950, y: 520};
          if (role === 'column') {
            const east = this.time < 150 ? e => -Math.max(0, e.x - 1000) * 0.9 : null;
            if (f.type === 'cavalry') this._aiHunt(f, foes, east); else this._aiAdvance(f, foes, NaN, east);
          } else if (role === 'centre') this._aiGuard(f, foes, everyone, {react: 215, leash: 250});
          else if (role === 'right') this._aiHunt(f, foes, e => Math.max(0, e.x - 760) * 0.8);
          else if (role === 'guard') {
            const near = e => Math.hypot(e.x - heights.x, e.y - heights.y) * 0.8;
            if (!this._guardReleased) this._aiHold(f, f._homeAngle);
            else if (f.type === 'cavalry') this._aiHunt(f, foes, near);
            else this._aiAdvance(f, foes, NaN, near);
          } else this._aiHold(f, f._homeAngle);
        } else if (f._after > this.time && !foes.some(e => distance(f, e) < 270)) this._aiHold(f, f._homeAngle);   // a later wave, still waiting
        else if (role === 'wall') this._aiGuard(f, foes, everyone, {wall: true, leash: 330});   // never leaves its post
        else if (role === 'guard' && !sally) this._aiGuard(f, foes, everyone, {react: f.type === 'cavalry' ? 240 : 190, leash: 300});
        else if (role === 'volley' && !sally) this._aiHold(f, f._homeAngle);
        else if (role === 'support') this._aiSupport(f, foes);
        else if (role === 'screen' || role === 'volley' || (!role && f.type === 'archers')) this._aiSkirmish(f, foes, mine);
        else if (f.type === 'cavalry') this._aiHunt(f, foes);
        else if (f.type === 'artillery') this._aiHold(f, f._homeAngle);
        else this._aiAdvance(f, foes, front);
      }
    }

    // ---- Movement ---------------------------------------------------------

    _separate(dt) {
      const list = this.formations;
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (!viable(a)) continue;
        for (let j = i + 1; j < list.length; j++) {
          const b = list[j];
          if (!viable(b)) continue;
          if (a.team !== b.team) {
            // Opposing formations cannot share ground: this is the battle line.
            if (distance(a, b) > 230) continue;
            const s = separation(box(a), box(b));
            if (s.gap >= 0) continue;
            const overlap = -s.gap;
            const firmA = a.command === 'hold' || a.stance === 'shieldwall' || a.stance === 'square';
            const firmB = b.command === 'hold' || b.stance === 'shieldwall' || b.stance === 'square';
            let shareA = firmA === firmB ? 0.5 : firmA ? 0 : 1;
            if (shareA > 0 && !this._position(a, a.x + s.nx * overlap * shareA, a.y + s.ny * overlap * shareA, true)) shareA = 0;
            if (shareA < 1) this._position(b, b.x - s.nx * overlap * (1 - shareA), b.y - s.ny * overlap * (1 - shareA), true);
            continue;
          }
          const moveA = a.command !== 'hold';
          const moveB = b.command !== 'hold';
          if (!moveA && !moveB) continue;
          let dx = a.x - b.x;
          let dy = a.y - b.y;
          let d = Math.hypot(dx, dy);
          const spacing = Math.min(125, (a.width + b.width) * 0.3 + (a.depth + b.depth) * 0.2);
          if (d >= spacing) continue;
          if (d < 0.01) {
            dx = Math.cos((a.id + b.id) * 2.4);
            dy = Math.sin((a.id + b.id) * 2.4);
            d = 1;
          }
          const correction = Math.min(spacing - d, 12 * dt) / (moveA && moveB ? 2 : 1);
          if (moveA) this._position(a, a.x + dx / d * correction, a.y + dy / d * correction, true);
          if (moveB) this._position(b, b.x - dx / d * correction, b.y - dy / d * correction, true);
        }
      }
    }

    _move(f, dt) {
      f._moved = 0;
      f._pathClock -= dt;
      f.reload = Math.max(0, f.reload - dt / (1 + f.fatigue * 0.006));
      f._impactClock = Math.max(0, f._impactClock - dt);
      f._underFire = Math.max(0, f._underFire - dt);
      if (!present(f)) return;
      const routing = f.status === 'routing';
      let target = null;
      if (routing) {
        f.targetY = this._south[f.team] ? HEIGHT - 16 : 16;
        if (!Number.isFinite(f._retreatX)) f._retreatX = f.x;
        f.targetX = f._retreatX;
      } else if (f.targetId !== null) {
        target = this.formations[f.targetId];
        const lost = !target || target.team === f.team || !present(target) || (target.status === 'routing' && !f._chase);
        if (lost) {
          target = f.command === 'charge' ? this._nearest(f) : null;
          f.targetId = target ? target.id : null;
          f._chase = false;
          if (!target) { this._nextOrder(f); return; }
        }
        f.targetX = target.x;
        f.targetY = target.y;
      }
      const terrain = this._sampleFormation(f);
      if (f.command === 'hold') {
        f.status = 'holding';
        f.momentum = Math.max(0, f.momentum - dt);
        if (!f.engaged) this._turn(f, f._faceAngle, dt, f.type === 'artillery' ? 0.4 : 0.9);
        return;
      }
      const targetDistance = Math.hypot(f.targetX - f.x, f.targetY - f.y);
      const contacts = this._contactList[f.id];
      if (target) {
        const standOff = f.range && f.ammo > 0 && f.command !== 'charge' && viable(target) &&
          targetDistance <= f.range * this._rangeFactor() * 0.78 && this.terrain.lineOfSight(f.x, f.y, target.x, target.y);
        const touching = contacts.some(c => c.o === target && c.gap <= 3);
        if (standOff || touching) {
          // Shooters aim; a formation already fighting to its front keeps its line.
          if (!touching || aspect(f, target) < 0.45) this._turn(f, Math.atan2(target.y - f.y, target.x - f.x), dt, 1);
          f.status = 'attacking';
          f.momentum = Math.max(0, f.momentum - dt * 0.32);
          return;
        }
      } else if (targetDistance <= 3) {
        f.momentum = 0;
        if (!routing) this._nextOrder(f);
        return;
      }
      const drift = Math.hypot(f.targetX - f._plannedX, f.targetY - f._plannedY);
      if (!Number.isFinite(f._plannedX) || (f._pathClock <= 0 && (drift > 45 || !f._path.length))) this._planPath(f);
      while (f._path.length && Math.hypot(f._path[0].x - f.x, f._path[0].y - f.y) < 5) f._path.shift();
      const point = f._path[0];
      if (!point) {
        f.momentum = 0;
        if (!routing) {
          f.status = 'holding';
          // A march that cannot get any closer counts as finished.
          f._stuck += dt;
          if (f.command === 'move' && f._stuck > 1) this._nextOrder(f);
        }
        return;
      }
      const dx = point.x - f.x, dy = point.y - f.y;
      const d = Math.hypot(dx, dy);
      if (!routing) {
        // An enemy formation squarely ahead stops the advance; the two fight.
        const blocker = contacts.find(c => viable(c.o) && c.gap < 3 && -(c.nx * dx + c.ny * dy) / d > 0.25);
        if (blocker) {
          if (aspect(f, blocker.o) < 0.45) this._turn(f, Math.atan2(blocker.o.y - f.y, blocker.o.x - f.x), dt, 0.8);
          f.status = 'attacking';
          f.momentum = Math.max(0, f.momentum - dt * 0.32);
          return;
        }
      }
      const desired = Math.atan2(dy, dx);
      const turn = this._turn(f, desired, dt, 1.6);
      const charging = f.command === 'charge' && f.type !== 'artillery' && f.fatigue < 82;
      f.chargeTime = charging ? 1 : 0;
      const stanceSpeed = f.stance === 'square' ? 0.48 : f.stance === 'shieldwall' ? 0.5 : f.stance === 'column' ? 1.18 : 1;
      const terrainSpeed = terrain.speed * (f.type === 'cavalry' && terrain.cover > 0.2 ? 0.7 : 1);
      const nextTerrain = this.terrain.sample(point.x, point.y);
      const uphill = clamp(1 - Math.max(0, nextTerrain.elevation - terrain.elevation) / Math.max(60, d) * 0.9, 0.58, 1);
      const speed = f.speed * stanceSpeed * (charging ? 1.35 : routing ? 1.15 : 1) * terrainSpeed * uphill *
        (1 - f.fatigue * 0.0045) * (0.65 + f.cohesion * 0.0035) * clamp(1 - Math.abs(turn) / Math.PI * 0.65, 0.35, 1);
      const step = Math.max(0, Math.min(d, speed * dt));
      if (!this._position(f, f.x + dx / d * step, f.y + dy / d * step)) { f._path = []; f._pathClock = 0; f._stuck += dt; }
      else f._stuck = Math.max(0, f._stuck - dt * 0.4);
      f.momentum = clamp(f.momentum + (charging && f.type === 'cavalry' && terrain.cover < 0.2 ? dt * 0.16 : -dt * 0.35), 0, 1);
      if (!routing) f.status = charging ? 'charging' : 'moving';
    }

    // ---- Combat -----------------------------------------------------------

    _findContacts() {
      const lists = this._contactList;
      for (const list of lists) list.length = 0;
      const formations = this.formations;
      const boxes = formations.map(f => present(f) ? box(f) : null);
      for (let i = 0; i < formations.length; i++) {
        if (!boxes[i]) continue;
        const a = formations[i];
        for (let j = i + 1; j < formations.length; j++) {
          const b = formations[j];
          if (!boxes[j] || a.team === b.team) continue;
          const bothFight = viable(a) && viable(b);
          if (!bothFight && !viable(a) && !viable(b)) continue;
          if (distance(a, b) > 250) continue;
          const s = separation(boxes[i], boxes[j]);
          if (s.gap > (bothFight ? MELEE_GAP : 9)) continue;
          lists[i].push({o: b, gap: s.gap, nx: s.nx, ny: s.ny});
          lists[j].push({o: a, gap: s.gap, nx: -s.nx, ny: -s.ny});
        }
      }
    }

    _fighters(f) {
      return Math.pow(f.count, 0.8) * this._refPower;
    }

    _fight(dt) {
      const count = this.formations.length;
      const damage = this._damage = new Float64Array(count);
      const pressure = this._pressure = new Float64Array(count);
      const disruption = this._disruption = new Float64Array(count);
      const engaged = this._engaged = new Uint8Array(count);
      const pushX = this._pushX = new Float64Array(count);
      const pushY = this._pushY = new Float64Array(count);
      const mass = new Float64Array(count);
      for (const f of this.formations) {
        f.engaged = false; f.flanked = 0; f.foeAngle = null; f.combatTargetId = null;
        if (!viable(f)) continue;
        this._sampleFormation(f);
        const stance = f.stance === 'shieldwall' ? 1.5 : f.stance === 'square' ? 1.4 : f.stance === 'column' ? 1.25 : 1;
        mass[f.id] = this._fighters(f) * f._q.skill * (0.5 + f.cohesion / 200) * (0.6 + f.morale / 250) * stance *
          (1 + f.momentum * (f.type === 'cavalry' ? 1.4 : 0)) * (f.command === 'hold' ? 1.2 : 1) *
          (f.type === 'archers' || f.type === 'artillery' ? 0.4 : 1) * (1 + f.elevation * 0.004);
      }
      const reach = this._rangeFactor();
      for (const f of this.formations) {
        if (!viable(f)) continue;
        const contacts = this._contactList[f.id];
        const readiness = f._skill * f._q.skill * (0.55 + f.morale / 180) * (0.55 + f.cohesion * 0.0045) * (1 - f.fatigue * 0.004);
        let dealt = 0, primary = null;
        let foes = 0, bestScore = -Infinity;
        for (const c of contacts) {
          if (!viable(c.o)) continue;
          foes++;
          c.facing = aspect(f, c.o);
          const score = (c.o.id === f.targetId ? 0.4 : 0) + c.facing - c.gap * 0.01;
          if (score > bestScore) { bestScore = score; primary = c; }
        }
        if (primary) {
          f.engaged = true;
          f.combatTargetId = primary.o.id;
          f.foeAngle = Math.atan2(primary.o.y - f.y, primary.o.x - f.x);
          f._lastFoeId = primary.o.id; f._lastFoeTime = this.time;
          engaged[f.id] = 1;
          // Taken in the flank or rear with nobody to its front, a standing
          // formation wheels to meet the attack. One pinned frontally cannot.
          if (f._moved < dt * 3 && primary.facing < 0.45) this._turn(f, f.foeAngle, dt, 0.5 * (0.5 + f.cohesion / 200));
          for (const c of contacts) {
            const t = c.o;
            if (!viable(t)) continue;
            engaged[t.id] = 1;
            const share = foes === 1 ? 1 : c === primary ? 0.6 : 0.4 / (foes - 1);
            const side = aspect(t, f);
            const flank = t.stance === 'square' ? 0 : side < -0.45 ? 2 : side < 0.45 ? 1 : 0;
            let power = readiness;
            if (f.type === 'archers') power *= 0.45;
            if (f.type === 'artillery') power *= 0.16;
            if (f.type === 'cavalry') {
              const square = t.stance === 'square' && t.cohesion > 35;
              power *= square ? 0.29 : (f.weapon === 'javelin' ? 0.9 : 1.15) + f.momentum * (f._shock ? 2.1 : 1.6);
              // Horses will not press home against the front of steady foot.
              if (!square && !flank && t.type === 'infantry' && t.cohesion > 45) {
                power *= t.weapon === 'spear' || t.stance === 'shieldwall' ? 0.55 : 0.75;
              }
              // Planted stakes do the same for archers who have not left them.
              const staked = !flank && planted(t);
              if (staked) power *= 0.45;
              if (f.momentum > 0.3 && !square && !staked) {
                pressure[t.id] += dt * f.momentum * 0.85 * share;
                disruption[t.id] += dt * f.momentum * 1.5 * share;
              }
            }
            if (f.stance === 'column') power *= 0.78;
            else if (f.stance === 'square') power *= 0.75;
            else if (f.stance === 'shieldwall') power *= 0.85;
            if (c.facing < 0.45) power *= 0.6;
            if (flank) {
              const rear = flank === 2;
              power *= rear ? 1.7 : 1.35;
              pressure[t.id] += dt * (rear ? 1.1 : 0.45) * share;
              disruption[t.id] += dt * (rear ? 0.9 : 0.35) * share;
              if (t.flanked < flank) t.flanked = flank;
            } else if (t.stance === 'shieldwall') power *= 0.62;
            power *= clamp(1 + (f.elevation - t.elevation) * 0.007, 0.65, 1.3) * t._a.melee;
            const amount = this._fighters(f) * power * MELEE_RATE * dt * share;
            damage[t.id] += amount;
            dealt += amount;
            // The heavier, steadier side shoves the other back a step at a time.
            const mine = mass[f.id] * (flank ? 1.4 : 1) * (c.facing < 0.45 ? 0.5 : 1);
            const imbalance = (mine - mass[t.id]) / (mine + mass[t.id] || 1);
            if (imbalance > 0.08 && f.command !== 'hold') {
              pushX[t.id] -= c.nx * PUSH_RATE * (imbalance - 0.08) * share;
              pushY[t.id] -= c.ny * PUSH_RATE * (imbalance - 0.08) * share;
            }
          }
          if (f._impactClock <= 0) {
            const t = primary.o;
            const reachOut = Math.min(f.depth, f.width) / 2;
            this._emit('impact', f, {x: f.x - primary.nx * reachOut, y: f.y - primary.ny * reachOut, width: Math.min(f.width, t.width)}, 0.6,
              {charge: f.momentum > 0.35 ? 1 : 0});
            f._impactClock = 0.9 + this.random() * 0.5;
          }
        } else if (contacts.length) {
          // Only broken enemies within reach: cut them down as they run.
          const prey = contacts[0].o;
          const amount = this._fighters(f) * readiness * MELEE_RATE * dt * (f.type === 'cavalry' ? 2.4 : 1.4) *
            (f.type === 'archers' || f.type === 'artillery' ? 0.3 : 1);
          damage[prey.id] += amount;
          dealt += amount;
          f.combatTargetId = prey.id;
        } else if (f.range && f.ammo > 0 && f._moved < dt * 8) {
          // Pick an exposed target; nearby friendly ranks may block a shot at the closest enemy.
          let best = Infinity, target = null, turnTo = null, turnBest = Infinity;
          if (f.reload <= 0) {
            const arc = this._firingArc(f);
            for (const candidate of this.formations) {
              if (candidate.team === f.team || !viable(candidate)) continue;
              const range = distance(f, candidate);
              if (range > f.range * reach || range >= Math.max(best, turnBest)) continue;
              if (!this._inReach(f, candidate)) continue;
              const bearing = Math.atan2(candidate.y - f.y, candidate.x - f.x);
              if (angleDistance(bearing, f.angle) <= arc) { best = range; target = candidate; }
              else if (range < turnBest) { turnBest = range; turnTo = bearing; }
            }
          }
          if (target) {
            f.combatTargetId = target.id;
            const weapon = WEAPONS[f.weapon];
            const accuracy = clamp(1.15 - best / (f.range * reach) * 0.65, 0.4, 1);
            const elevation = clamp(1 + (f.elevation - target.elevation) * 0.004, 0.72, 1.22);
            const square = target.stance === 'square' ? (f.weapon === 'cannon' ? 1.7 : 1.2) : 1;
            const frontage = f.stance === 'column' ? 0.55 : f.stance === 'square' ? 0.4 : 1;
            const cover = 1 - target.cover * (f.weapon === 'cannon' ? 0.6 : 0.9);
            let shields = 1;
            if (target.stance === 'shieldwall' && f.weapon !== 'cannon') {
              const side = Math.cos(target.angle) * (f.x - target.x) + Math.sin(target.angle) * (f.y - target.y);
              if (side > 0) shields = 0.55;
            }
            const amount = f.count * weapon.power * readiness * accuracy * elevation * square * frontage * cover * shields * target._a.missile;
            damage[target.id] += amount;
            dealt += amount;
            pressure[target.id] += f.weapon === 'cannon' ? 2.2 : f.weapon === 'musket' ? 0.6 : 0.2;
            disruption[target.id] += f.weapon === 'cannon' ? 2 : 0.4;
            f.ammo--;
            f.reload = f.reloadDuration;
            f.fatigue = clamp(f.fatigue + 0.45, 0, 100);
            this._emit(weapon.effect, f, target, weapon.effect === 'arrow' ? 2.4 : weapon.effect === 'cannon' ? 4.5 : 3.2,
              {weapon: f.weapon});
          } else if (turnTo !== null && f.status !== 'moving' && f.status !== 'charging') {
            // Nothing to shoot ahead: wheel toward the nearest enemy in reach.
            this._turn(f, turnTo, dt, f.type === 'artillery' ? 0.3 : 0.9);
          }
        }
        if (dealt > 0) {
          if (f.status !== 'charging' && f.status !== 'moving') f.status = 'attacking';
          f._killFraction += dealt;
          const credited = Math.floor(f._killFraction);
          f.kills += credited;
          f._killFraction -= credited;
        }
      }
    }

    _broke(f) {
      for (const ally of this.formations) {
        if (ally === f || ally.team !== f.team || !viable(ally)) continue;
        if (distance(ally, f) < 270) {
          ally.morale = Math.max(0, ally.morale - 5 * ally._q.resolve);
          ally.cohesion = Math.max(0, ally.cohesion - 5);
        }
        // An army that sees its commander's standard fall loses heart.
        if (f.general) ally.morale = Math.max(0, ally.morale - 10 * ally._q.resolve);
      }
      this._event(f.general ? 'general' : 'rout', f);
    }

    _resolve(dt) {
      const damage = this._damage, pressure = this._pressure, disruption = this._disruption, engaged = this._engaged;
      const generals = [null, null];
      for (const f of this.formations) if (f.general && viable(f)) generals[f.team] = f;
      for (const f of this.formations) {
        if (!present(f)) continue;
        const effectiveDamage = Math.min(f.count, damage[f.id]);
        f._lossFraction += effectiveDamage;
        const lost = Math.min(f.count, Math.floor(f._lossFraction));
        f.count -= lost;
        f._lossFraction -= lost;
        if (f.status === 'routing') {
          if (f.count <= 0) { f.count = 0; f.status = 'defeated'; continue; }
          if ((this._south[f.team] ? HEIGHT - f.y : f.y) < 36) { f.fled = true; f.status = 'defeated'; continue; }
          const pursuer = this._nearest(f);
          f._safe = effectiveDamage === 0 && (!pursuer || distance(f, pursuer) > 330) ? f._safe + dt : 0;
          if (f._safe > 9 && !f.rallied && !f._spent && !this.collapsed[f.team] && f.count >= f.initial * 0.35) {
            // Left alone, a broken formation may reform once. Steadier troops
            // are likelier to; pursued ones never get the chance.
            if (this.random() > 0.85 - f._q.resolve * 0.35) { f._spent = true; continue; }
            f.rallied = true;
            f.status = 'holding'; f.command = 'hold';
            f.morale = 40; f.cohesion = 45;
            f.targetX = f.x; f.targetY = f.y; f.targetId = null;
            f._path = []; f._retreatX = NaN;
            f._faceAngle = this._south[f.team] ? NORTH : SOUTH;
            this._event('rally', f);
          }
          continue;
        }
        if (this._pushX[f.id] || this._pushY[f.id]) {
          // Nowhere to give ground (water, map edge): the ranks buckle instead.
          if (!this._position(f, f.x + this._pushX[f.id] * dt, f.y + this._pushY[f.id] * dt, true)) disruption[f.id] += dt * 0.6;
          else disruption[f.id] += dt * 0.05 * Math.hypot(this._pushX[f.id], this._pushY[f.id]);
        }
        const moving = f._moved > dt * 3;
        if (effectiveDamage > 0) f._underFire = 5;
        const threatened = engaged[f.id] || f._underFire > 0;
        const resting = !moving && !threatened;
        const roughness = clamp(1 - this.terrain.sample(f.x, f.y).speed, 0, 1);
        f.fatigue = clamp(f.fatigue + dt * (moving ? (f.chargeTime > 0 ? 1.75 : 0.48) + roughness * 0.9 : engaged[f.id] ? 0.22 : -0.8), 0, 100);
        f.cohesion = clamp(f.cohesion - effectiveDamage / Math.max(1, f.initial) * 40 - disruption[f.id] +
          dt * (resting ? 0.7 : moving ? -(roughness * 0.55 + (f.chargeTime > 0 ? 0.19 : 0.04)) : -0.025), 0, 100);
        const general = generals[f.team];
        const led = general && (general === f || distance(f, general) < 330);
        const casualtyShock = effectiveDamage / Math.max(1, f.initial) * 230;
        const moraleLoss = (casualtyShock + pressure[f.id] + (engaged[f.id] ? dt * 0.03 : 0)) * f._q.resolve * (led ? 0.85 : 1) +
          (this.collapsed[f.team] ? dt * 1.1 : 0);
        f.morale = clamp(f.morale - moraleLoss + (resting ? dt * (led ? 0.42 : 0.24) : 0), 0, 100);
        if (f.count <= 0) {
          f.count = 0; f.morale = 0; f.status = 'defeated';
          this._broke(f);
        } else if (f.morale <= 18 || f.count < f.initial * 0.23 || (f.cohesion < 14 && f.morale < 40)) {
          f.status = 'routing'; f.command = 'route'; f.targetId = null;
          f.engaged = false; f.momentum = 0;
          f._orders = []; f._chase = false; f._pursue = null;
          f._path = []; f._pathClock = 0; f._plannedX = NaN; f._retreatX = NaN; f._safe = 0;
          this._broke(f);
        }
      }
    }

    _armyState(dt) {
      const strength = [0, 0];
      for (const f of this.formations) if (viable(f)) strength[f.team] += f.count;
      for (let team = 0; team < 2; team++) {
        if (!this.collapsed[team] && strength[team] > 0 && strength[team] < this._startStrength[team] * 0.36) {
          this.collapsed[team] = true;
          this._event('collapse', null, {team});
        }
      }
      const goal = this.objective;
      if (!goal) return;
      const near = [0, 0];
      for (const f of this.formations) {
        if (viable(f) && Math.hypot(f.x - goal.x, f.y - goal.y) < goal.r) near[f.team] += f.count;
      }
      const attacker = 1 - goal.holder;
      const taking = near[attacker] > this._startStrength[attacker] * 0.05 && near[attacker] >= near[goal.holder] * 2;
      goal.progress = clamp(goal.progress + (taking ? dt / 30 : -dt / 18), 0, 1);
      if (goal.progress >= 1) {
        const loser = goal.holder;
        goal.holder = attacker;
        goal.progress = 0;
        for (const f of this.formations) {
          if (f.team === loser && viable(f)) f.morale = Math.max(0, f.morale - 14 * f._q.resolve);
        }
        this._event('objective', null, {team: attacker, name: goal.name});
      }
    }

    update(dt) {
      if (this.winner || !Number.isFinite(dt) || dt <= 0) return;
      dt = Math.min(dt, 0.05);
      if (!this._started) {
        this._started = true;
        for (const f of this.formations) if (viable(f)) this._startStrength[f.team] += f.count;
      }
      this.time += dt;
      for (const f of this.formations) {
        if (!f.away || this.time < f.arrives) continue;
        f.away = false;
        if (f.count > 0) { this._startStrength[f.team] += f.count; this._sampleFormation(f); this._event('arrive', f); }
      }
      this.effects = this.effects.filter(effect => this.time - effect.time < effect.life);
      this._aiClock -= dt;
      if (this._aiClock <= 0) { this._ai(); this._aiClock = this._aiInterval; }
      for (const f of this.formations) this._move(f, dt);
      this._separate(dt);
      for (const f of this.formations) if (f.stakes) f.staked = planted(f);
      this._findContacts();
      this._fight(dt);
      this._resolve(dt);
      this._armyState(dt);
      this._checkWinner();
      if (!this.winner && this.time >= this.timeLimit) {
        const strength = [0, 0];
        for (const f of this.formations) if (viable(f)) strength[f.team] += f.count * (0.4 + f.morale / 250 + f.cohesion / 500);
        // Whoever still holds the contested ground at dusk has the better claim.
        if (this.objective) strength[this.objective.holder] *= 1.25;
        const difference = Math.abs(strength[0] - strength[1]);
        this.winner = difference < Math.max(strength[0], strength[1]) * 0.03 ? 'draw' : strength[0] > strength[1] ? 'friendly' : 'enemy';
        // An army that had to break the other and did not has lost the day.
        const assailant = ASSAILANT[this.scenarioId];
        if (assailant != null) this.winner = (assailant ^ this.side) === 0 ? 'enemy' : 'friendly';
        this.resultReason = 'time_limit';
      }
    }

    _checkWinner() {
      const active = [false, false];
      for (const f of this.formations) if (viable(f)) active[f.team] = true;
      if (!active[0] && !active[1]) this.winner = 'draw';
      else if (!active[0]) this.winner = 'enemy';
      else if (!active[1]) this.winner = 'friendly';
      if (this.winner) this.resultReason = 'army_routed';
    }

    getStats() {
      const counts = [0, 0];
      const morale = [0, 0];
      const active = [0, 0];
      const routed = [0, 0];
      const fatigue = [0, 0];
      const cohesion = [0, 0];
      const reserve = [0, 0];
      for (const f of this.formations) {
        counts[f.team] += f.count;
        morale[f.team] += f.count * f.morale;
        fatigue[f.team] += f.count * f.fatigue;
        cohesion[f.team] += f.count * f.cohesion;
        if (viable(f)) active[f.team] += f.count;
        else if (f.away) reserve[f.team] += f.count;
        else routed[f.team] += f.count;
      }
      return {
        friendly: counts[0], enemy: counts[1],
        friendlyInitial: this.friendlyInitial, enemyInitial: this.enemyInitial,
        friendlyMorale: counts[0] ? morale[0] / counts[0] : 0,
        enemyMorale: counts[1] ? morale[1] / counts[1] : 0,
        friendlyFatigue: counts[0] ? fatigue[0] / counts[0] : 0,
        enemyFatigue: counts[1] ? fatigue[1] / counts[1] : 0,
        friendlyCohesion: counts[0] ? cohesion[0] / counts[0] : 0,
        enemyCohesion: counts[1] ? cohesion[1] / counts[1] : 0,
        friendlyActive: active[0], enemyActive: active[1],
        friendlyRouted: routed[0], enemyRouted: routed[1],
        friendlyReserve: reserve[0], enemyReserve: reserve[1],
        friendlyCollapsed: this.collapsed[0], enemyCollapsed: this.collapsed[1],
        fog: this.fog ? 1 - smooth((this.time - this.fog.until * 0.45) / (this.fog.until * 0.55)) : 0,
        objective: this.objective ? {...this.objective} : null,
        time: this.time, winner: this.winner, timeLimit: this.timeLimit, resultReason: this.resultReason
      };
    }

    snapshot() {
      return {
        ...this.getStats(),
        formations: this.formations.map(f => Object.fromEntries(Object.entries(f).filter(([key]) => !key.startsWith('_')))),
        effects: this.effects.map(effect => ({...effect}))
      };
    }
  }

  BattleEngine.QUALITY = QUALITY;
  global.BattleEngine = BattleEngine;
})(typeof window !== 'undefined' ? window : globalThis);
