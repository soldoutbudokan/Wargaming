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
