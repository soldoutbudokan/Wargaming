# 0.3.0 — Battles worth fighting, a field worth looking at

Gameplay

- Formations now fight as oriented rectangles. A unit can fight several enemies at once; front, flank, and rear are decided by where the attacker stands, and the losing line is pushed back.
- Units have a quality (levy to elite) and an armour class. Missiles and charges are scaled against armour; steady spears stop frontal cavalry.
- Morale decides battles. Flank and rear attacks, casualties, a dead general, and routing neighbours break units. Broken units run, may be ridden down, and may rally once if left alone. An army that loses enough formations collapses.
- Each battle has a ground objective and an opening deployment closer to the historical one. Austerlitz starts in fog that shortens every weapon's reach.
- The opponent keeps a line, guards flanks, screens with skirmishers, commits reserves, and looks for open flanks. Three difficulty levels.
- Orders can be queued with Shift and given a facing by dragging the right mouse button. Sword and spear infantry can lock a shield wall.
- A blind charge now usually loses. Scripted plans (double envelopment at Cannae, an oblique attack at Hastings, holding the right and striking the Pratzen at Austerlitz) win all three battles at the default difficulty.

Graphics

- Terrain is painted as a shaded heightfield with field parcels, roads, river banks and fords, villages, camps, lit tree crowns, and map lettering. Each battle has its own palette and army colours.
- Soldiers trail their formation when it wheels, press toward the enemy in melee, and scatter when they rout. Close views draw larger figures.
- Arrow volleys arc and stick, muskets flash along the firing line, cannon throw smoke and dirt, moving units raise dust, and casualties, craters, and trampled ground stay on the field.
- Banners show strength and morale bars plus badges for generals, flanked, fighting, and routing units. Queued orders and the facing preview are drawn on the field.
- Drifting cloud shadows, and fog that thins as it lifts or as the camera closes in.

Interface

- New dark layout: a slim top bar with the army balance, the map across the full width, and a command dock with the roster, the selected unit, orders, and a minimap.
- Battle briefing with the objective, a feed of battlefield reports, hover tooltips, control groups, double-click selection, and pinch zoom on touch screens.
- An after-action report with losses, broken formations, the hardest-fighting unit, and a chart of both armies' fighting strength.

# 0.2.0 — More realistic battles

- Terrain now affects play. Rivers require crossings, ponds block movement, woodland provides cover and obscures sight, and elevation changes combat advantage.
- Added route finding around blocked terrain, shared with the drawn battlefield.
- Added fatigue, cohesion, recovery during rest, momentum in cavalry charges, and morale shocks from nearby retreats.
- Added weapon profiles for bows, slings, muskets, and cannon, with finite volleys, reloads, facing limits, and obstructed firing lanes.
- Austerlitz uses musket infantry and artillery crews; square formation is available only to musket infantry.
- Added close views of soldiers and horses, visible gun batteries, weapon effects, smoke, dust, and range indicators.
- Added a formation condition panel for morale, cohesion, fatigue, ammunition, reload progress, and terrain.
- Replay now records four times per simulated second and preserves battle effects.
- Added terrain and DOM integration tests. Browser/GPU verification remains separate.
