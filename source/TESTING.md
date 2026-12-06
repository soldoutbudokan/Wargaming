# Verification record — version 0.4

- `npm test` passes: terrain, engine, audio, renderer contract, and the JSDOM app harness (sixteen groups). New engine checks: all six battles to a result at 100,000 soldiers, each from both sides, deployment rules on every field, reinforcements inert until 2:30 and 3:35 at Waterloo, later waves holding until their time, longbows and stakes, and the dusk rule. New app groups: commanding the other army, deployment by drag, the guided battle played through to a win, and the three later battles.
- `node test-ui.cjs` passes in headless Chromium with WebGL on SwiftShader: everything in the 0.3 list plus the guide offer, steps, skip, and remembered choice; sound start, mute, and an offline render of every call and effect with level checks; six battle cards; Waterloo with three formations still marching; Agincourt with six staked formations; deployment drag and turn; switching sides.
- The guided battle was played with real clicks in Chromium: victory at about 201 s, with the two automatic pauses, and again on a 390×844 touch viewport.
- Scripted battles for balance, both sides, three difficulties at 10,000 soldiers and the default difficulty at 100,000. Each army in the three new battles has at least one plan that wins at every level tested. Giving no orders loses at Waterloo from either side and as the French at Agincourt (on the clock); it wins as the English at Agincourt, which is the point of that battle, and sometimes at Gaugamela against the cautious opponent. Examples at 100,000 on the default difficulty: Macedon pressing wins Gaugamela in about 152 s and Persia in about 135 s; the English win Agincourt by standing (427 s) or pressing once the French arrive (243 s), and the French win only by going through the woods (179 s); at Waterloo the French win by pressing before the Prussians arrive (275 s) and the Allies by pressing after (215 s).
- Screenshots were inspected for each new battle at deployment and mid-battle, the Prussian arrival, planted and abandoned stakes, and close views of a melee with and without the contact line, in WebGL and in the Canvas fallback.

Not verified: frame rate on real GPUs (software GL gave 28–58 FPS here), browsers other than Chromium, touch gestures on a physical device, and how the sound actually sounds (only signal levels were checked). The three Britannica source links could not be opened from the build environment.

# Verification record — version 0.3

- `npm test` passes: terrain, engine, renderer contract, and the JSDOM app harness. The app harness gained two groups (twelve in total): right-click orders, queued orders, facing drags, control groups, same-arm selection and hover tips; and a full battle through to the after-action card.
- `node test-ui.cjs` passes in headless Chromium with WebGL on SwiftShader (software GL): 100,000 points drawn with no GL error, selection, left- and right-click orders, facing drag, hover tip, pause, formations, replay, all three scenarios, notes, and the 390×844 layout without horizontal overflow.
- Scripted battles at 100,000 soldiers on the default difficulty: holding or charging everything loses in most cases; a double envelopment wins Cannae in about 216 s, an oblique attack wins Hastings in about 254 s, and holding the right while striking the Pratzen wins Austerlitz in about 209 s. A blind charge ends in 137–304 s.
- Screenshots of all three battles were inspected at deployment, mid-battle, medium zoom, and close zoom at 1440×900, plus 100,000 soldiers and a 390×844 phone viewport.

Not verified: frame rate on real GPUs (software GL gave 19–45 FPS here), browsers other than Chromium, and touch gestures on a physical device.

# Verification record — version 0.2

Completed during creation:

- JavaScript syntax checks for the application, simulation, renderer, and scenarios.
- Simulation tests for exact 100,000-soldier allocation, period weapons, fatigue and rest, fatigue slowing movement, volleys, ammunition, reloads, firing arcs, friendly obstruction, cover, elevation, cavalry versus squares, deterministic outcomes, isolated snapshots, and completed battles.
- Terrain tests for ford detours, impassable water, blocked destinations, pond avoidance, ridge/forest sight, and 479 generated routes checked at one-unit intervals.
- DOM integration tests using JSDOM with the real application, terrain, and simulation and a mocked renderer. All ten groups pass: initialization, 100k reset, selection/orders/condition panel, water rejection and movement, simulation/pause/recording, replay/scrub/restart/return, running-state restoration, scenarios/period weapons/ammo/notes, small-screen pointer coordinates, and keyboard/camera controls.
- Native Canvas rendering and visual inspection of the updated terrain, formations, and close views. Renderer regression checks pass for shared terrain identity, exact 100k vertex/survivor counts, crew/gun identity, zoom and coordinate transforms, effects, casualty/replay state, and matching shader precision. These checks do not execute a GPU shader.

Scripted charge-all battles at the fixed 1/30-second simulation step ended naturally after approximately 179 seconds at Cannae, 271 seconds at Hastings, and 239 seconds at Austerlitz. These are test runs, not a prediction of every player's outcome.

The bundled Playwright browser integration suite remains **unverified**: Chromium could not start in the original local execution environment. The Canvas pictures used during development were renderer checks, not browser screenshots. The passing DOM harness does not replace browser validation.

## GitHub Pages live browser verification — 2026-09-26

The published game at https://soldoutbudokan.github.io/Wargaming/ was manually exercised in a separate Chromium browser after GitHub Pages reported a successful deployment. The root page loads with its inline styles and scripts. Verified the 100,000-soldier setting, formation selection, map movement orders, charge orders, battle progression with casualties and changing morale/fatigue, tactical pause, troop inspection and camera fit, recorded replay and return to battle, and all three scenario loads. Desktop layout and battlefield rendering were inspected in actual browser screenshots.

This browser used the Canvas fallback. Its displayed frame-rate counter was approximately 59–60 FPS during the tested Cannae battle, which is an observation for this environment, not a performance guarantee. Real GPU shader execution, other browsers, mobile layout, and performance on player devices remain unverified. All four local regression suites passed again against the staged Pages source. This manual smoke test does not imply that the separate Playwright suite ran.

The simulation is intentionally simplified and does not establish historical fidelity or independently simulated soldier behavior.
