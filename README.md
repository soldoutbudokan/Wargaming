# Wargaming — Field Command

[Play Field Command](https://soldoutbudokan.github.io/Wargaming/)

A browser battle game with six battles (Cannae, Gaugamela, Hastings, Agincourt, Austerlitz, and Waterloo), each playable from either side, with up to 100,000 rendered soldiers, sound, tactical pause, and replay. No installation or account is needed to play.

New players are offered a guided first battle: ten short steps that teach selection, orders, facing, and the flank attack while winning Cannae. It can be reopened from the field guide (**?**).

## Controls

- Before the battle starts, drag a formation to place it anywhere inside your deployment zone; right-drag to turn it.
- Click a formation on the field or in the roster to select it. Shift-click or drag a box to select more; double-click to take every formation of the same arm.
- Right-click (or click) open ground to move, an enemy to attack. Hold the right button and drag to set the line's facing. **Shift** queues orders.
- **Space** pauses or resumes; **A** selects all; **H** holds; **C** charges; **M** turns sound on or off; **Ctrl+1–9** saves a group and **1–9** recalls it.
- **Switch sides** in the briefing, or the second button on each battle card, puts you in command of the other army.
- Scroll to zoom. Middle-drag, Alt-drag, the arrow keys, or the minimap pan.
- On touch screens, tap to select and command, drag to pan, and pinch to zoom.

## How battles are won

Armies break before they die. Each formation has a quality and armour class; morale falls under casualties, flank and rear attacks, a dead general, or neighbours running. Broken formations may rally if nobody chases them. When enough of an army has broken, the rest collapses.

Each battle has its own conditions: a ground objective (the Roman triarii, Senlac ridge, the Pratzen Heights, the ridge of Mont-Saint-Jean), morning fog at Austerlitz, a ploughed field and planted stakes at Agincourt, and Prussian corps that reach Waterloo at 2:30 and 3:35. At Agincourt and Waterloo the attacking army must break the other before the day ends. The opponent can be set to cautious, seasoned, or ruthless. Terrain, fatigue, cohesion, ammunition, reloads, cavalry momentum, cover, and elevation affect combat. The simulation runs by formation; the individual soldier marks are rendered separately and stop at the line where two formations meet. Frame rate depends on your device.

## GitHub Pages

The repository root contains the complete game in `index.html`. The `.nojekyll` file tells GitHub Pages to serve the static files directly. Pages publishes the root of `main`; no custom workflow, server, environment variables, or build service is required.

The URL includes the project path `/Wargaming/`. The published file contains its own scripts and styles, so it does not depend on root-relative asset paths or third-party CDNs.

Changes to `main` trigger GitHub's **pages build and deployment** workflow. Check the repository's Actions tab for deployment results. If the publishing source is changed, restore **Settings → Pages → Deploy from a branch → main → /(root)**.

## Development

Editable source, scenario notes, and tests are in [`source/`](source/).

```sh
cd source
npm install
npm test
python3 build.py
```

`build.py` rebuilds the root `index.html`; commit that file with your source changes to publish them. Node 24+ is used for development tests; players only need a modern browser.

For a local preview, run `python3 -m http.server 8000` from the repository root and open `http://localhost:8000/`. You can also open `index.html` directly offline.

## Scope

This is a 2D strategy prototype with simplified historical scenarios. Armies, terrain, ranges, reloads, and casualties are adjusted for play. It does not simulate 100,000 independent AI agents or reproduce surveyed historical battlefields.
