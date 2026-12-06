(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const format = n => Math.round(n).toLocaleString('en-US');
  const clock = t => `${Math.floor(t / 60).toString().padStart(2, '0')}:${Math.floor(t % 60).toString().padStart(2, '0')}`;
  const paths = {
    map: '<path d="m3 5 6-2 6 2 6-2v16l-6 2-6-2-6 2V5Z"/><path d="M9 3v16M15 5v16"/>',
    flag: '<path d="M5 21V3m0 1c5-4 9 4 15 0v10c-6 4-10-4-15 0"/>',
    play: '<path d="m8 4 12 8-12 8V4Z"/>',
    pause: '<path d="M8 4v16M16 4v16"/>',
    restart: '<path d="M3 11a9 9 0 1 1 2.6 7M3 4v7h7"/>',
    replay: '<path d="M3 10a9 9 0 1 1 2 8M3 4v6h6"/><path d="m10 8 6 4-6 4V8Z"/>',
    help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.2a2.6 2.6 0 1 1 3.7 2.4c-.8.4-1.2 1-1.2 1.9M12 17v.3"/>',
    fit: '<path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5"/><path d="M9 12h6m-3-3v6"/>',
    move: '<path d="M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4m10-8 4 4-4 4"/>',
    shield: '<path d="M12 3 3 7v5c0 5 9 9 9 9s9-4 9-9V7L12 3Z"/><path d="M12 7v10"/>',
    swords: '<path d="m4 3 17 17M3 4l1 5 5 1M3 21l5-5m8-8 5-5-1 5-3 1M4 15l5 5m6-5 5 5"/>',
    infantry: '<path d="M12 2v20M8 7l4-5 4 5M7 12h10"/><path d="M4 14v4c0 2 3 4 3 4s3-2 3-4v-4H4Z"/>',
    cavalry: '<path d="m7 21 1-6-3-3 3-6 4-1 2-3 1 4 4 5v10H7Z"/><path d="m8 9 3 2M12 6l-1 3M11 21v-5l3-4"/>',
    archers: '<path d="M7 2c14 5 14 15 0 20l4-10-4-10ZM3 12h18m-4-4 4 4-4 4"/>',
    musket: '<path d="m4 21 4-4-2-2 3-4 3 1L20 3m-8 9 2 2 7-9M3 18l3 3M9 11l3 3"/>',
    artillery: '<circle cx="8" cy="17" r="4"/><path d="m3 11 16-6 2 4-15 6m5 3 9 3M8 13v8m-4-4h8"/>',
    sound: '<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M16.5 8.5a5 5 0 0 1 0 7M19 6a8.5 8.5 0 0 1 0 12"/>',
    mute: '<path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="m17 9.5 5 5m0-5-5 5"/>'
  };
  const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || paths.infantry}</svg>`;
  document.querySelectorAll('[data-icon]').forEach(el => el.innerHTML = icon(el.dataset.icon));

  const map = $('map-container'), mini = $('minimap');
  let renderer;
  try { renderer = new BattleRenderer(map); }
  catch (error) { map.innerHTML = '<p style="padding:40px">The battlefield could not start. Please try a browser with Canvas support.</p>'; console.error(error); return; }
  // Sound is synthesised; it starts on the first click or key press, as browsers require.
  const audio = window.BattleAudio ? new BattleAudio() : null;
  const stored = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch (error) { return fallback; } };
  const store = (key, value) => { try { localStorage.setItem(key, value); } catch (error) { /* private browsing */ } };
  let soundOn = stored('fc-sound', 'on') !== 'off';
  if (audio) audio.setMuted(!soundOn);
  const cue = name => { if (audio) audio.cue(name); };
  let engine, scenario, side = 0, running = false, started = false, speed = 1;
  const RECORD_INTERVAL = .25;
  let selected = new Set(), snapshots = [], nextSnapshot = RECORD_INTERVAL;
  let coach = null;   // The guided first battle: null, {offer: true}, or {step, entered, held, over}.
  let replayMode = false, replayPlaying = false, replayCursor = 0, replayTime = 0;
  let pointer = null, selectionRect = null, facingPreview = null, hoverId = null, lastFrame = 0, accumulator = 0;
  let uiElapsed = 0, frameCount = 0, frameIndex = 0, fpsElapsed = 0, toastTimer;
  let savedRunning = false, lastEvent = null, lastClick = {id: null, time: 0};
  let zoomPending = 1, zoomX = 0, zoomY = 0, panX = 0, panY = 0;
  const groups = new Map();
  const cardNodes = new Map();
  // A formation that is `away` has not reached the field yet.
  const isViable = f => !!f && f.count > 0 && !f.away && !['routing', 'defeated'].includes(f.status);
  const isPresent = f => !!f && f.count > 0 && !f.away && !f.fled && f.status !== 'defeated';
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

  function currentFormations() {
    if (!replayMode) return engine.formations;
    const index = Math.min(Math.floor(replayCursor), snapshots.length - 1);
    const first = snapshots[index], next = snapshots[Math.min(index + 1, snapshots.length - 1)];
    const fraction = replayCursor - index;
    return first.formations.map((f, i) => {
      const n = next.formations[i];
      return {...f, x: f.x + (n.x - f.x) * fraction, y: f.y + (n.y - f.y) * fraction,
        angle: f.angle + wrap(n.angle - f.angle) * fraction, count: Math.round(f.count + (n.count - f.count) * fraction),
        width: f.width + (n.width - f.width) * fraction, depth: f.depth + (n.depth - f.depth) * fraction,
        morale: f.morale + (n.morale - f.morale) * fraction,
        fatigue: (f.fatigue || 0) + ((n.fatigue || 0) - (f.fatigue || 0)) * fraction,
        cohesion: (f.cohesion ?? 100) + ((n.cohesion ?? 100) - (f.cohesion ?? 100)) * fraction};
    });
  }

  function setReplayTime(time) {
    replayTime = Math.max(snapshots[0].time, Math.min(snapshots[snapshots.length - 1].time, time));
    let lo = 0, hi = snapshots.length - 1;
    while (lo < hi) { const mid = Math.ceil((lo + hi) / 2); if (snapshots[mid].time <= replayTime) lo = mid; else hi = mid - 1; }
    const next = Math.min(lo + 1, snapshots.length - 1), span = snapshots[next].time - snapshots[lo].time;
    replayCursor = lo + (span > 0 ? (replayTime - snapshots[lo].time) / span : 0);
  }

  function currentEffects() {
    if (!replayMode) return engine.effects || [];
    const i = Math.floor(replayCursor), seen = new Set();
    return [...(snapshots[i].effects || []), ...(snapshots[Math.min(i + 1, snapshots.length - 1)].effects || [])].filter(e => {
      if (seen.has(e.id) || replayTime < e.time || replayTime > e.time + e.life) return false;
      seen.add(e.id); return true;
    });
  }
  const unitRole = f => f.type === 'artillery' ? 'Artillery crew' : f.weapon === 'musket' ? 'Musket infantry' : f.type === 'cavalry' ? 'Cavalry' : f.weapon === 'sling' ? 'Slingers' : f.weapon === 'bow' ? 'Archers' : 'Infantry';
  const moraleWord = f => f.status === 'routing' ? 'Routing' : f.morale >= 70 ? 'Steady' : f.morale >= 45 ? 'Shaken' : f.morale >= 28 ? 'Wavering' : 'Close to breaking';
  const canTake = (f, stance) => stance === 'square' ? f.weapon === 'musket' : stance === 'shieldwall' ? f.type === 'infantry' && (f.weapon === 'sword' || f.weapon === 'spear') : true;

  function toast(message) {
    $('toast').textContent = message;
    $('toast').classList.add('visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').classList.remove('visible'), 2600);
  }

  function feed(message, tone) {
    const line = document.createElement('div');
    line.className = tone; line.textContent = message;
    $('event-feed').append(line);
    while ($('event-feed').children.length > 5) $('event-feed').firstChild.remove();
    setTimeout(() => line.remove(), 9000);
  }

  // Turn the engine's event log into short battlefield reports.
  function pumpEvents() {
    const events = engine.events || [];
    const start = lastEvent ? events.indexOf(lastEvent) + 1 : 0;
    for (let i = start; i < events.length; i++) {
      const e = events[i], ours = e.team === 0;
      if (audio) audio.event(e.type, ours);
      if (e.type === 'rout') feed(ours ? `${e.name} has broken and is running.` : `${scenario.enemy}: ${e.name} breaks and runs.`, ours ? 'bad' : 'good');
      else if (e.type === 'general') feed(ours ? `${e.name} has broken. Your army loses heart.` : `${e.name} has broken. The ${scenario.enemy} army wavers.`, ours ? 'bad' : 'key');
      else if (e.type === 'rally') feed(ours ? `${e.name} has rallied.` : `${scenario.enemy}: ${e.name} has rallied.`, ours ? 'good' : 'bad');
      else if (e.type === 'collapse') feed(ours ? 'Your army is collapsing.' : `The ${scenario.enemy} army is collapsing. Press them.`, ours ? 'bad' : 'key');
      else if (e.type === 'arrive') {
        feed(ours ? `${e.name} has reached the field. Give it orders.` : `${scenario.enemy}: ${e.name} has reached the field.`, ours ? 'good' : 'bad');
        if (ours) toast(`${e.name} has arrived. Select it and give it orders.`);
      }
      else if (e.type === 'objective') feed(ours ? `${e.name} is yours. The enemy is shaken.` : `${e.name} is lost.`, ours ? 'key' : 'bad');
    }
    if (events.length) lastEvent = events[events.length - 1];
  }

  function createCards() {
    $('unit-roster').replaceChildren(); cardNodes.clear();
    engine.formations.filter(f => f.team === 0).forEach(f => {
      const button = document.createElement('button');
      button.className = 'unit-card' + (f.general ? ' general' : ''); button.dataset.id = f.id;
      button.innerHTML = `<span class="unit-symbol">${icon(f.weapon === 'musket' ? 'musket' : f.type)}</span><span class="unit-name"></span><span class="unit-count"></span><span class="unit-status"></span><span class="unit-bars"><span class="strength-track"><span></span></span><span class="morale-track"><span></span></span></span>`;
      button.querySelector('.unit-name').textContent = f.name;
      button.addEventListener('click', event => {
        if (replayMode) return;
        if (f.away) { toast(`${f.name} reaches the field at ${clock(f.arrives)}.`); return; }
        if (!isViable(f)) { toast('This formation has left the fight.'); return; }
        selectIds([f.id], event.shiftKey || event.metaKey || event.ctrlKey);
      });
      button.addEventListener('dblclick', () => { if (isViable(f) && renderer.view) { renderer.view.cx = f.x; renderer.view.cy = f.y; } });
      cardNodes.set(f.id, button); $('unit-roster').append(button);
    });
  }

  function setBriefing(open) {
    $('briefing-card').classList.toggle('collapsed', !open);
    $('briefing-toggle').textContent = open ? '–' : '+';
    $('briefing-toggle').setAttribute('aria-expanded', String(open));
    $('briefing-toggle').setAttribute('aria-label', open ? 'Hide the briefing' : 'Show the briefing');
  }

  function loadBattle(id, total = +$('army-size').value, command = side, drill = false) {
    const battle = BATTLES.find(s => s.id === id) || BATTLES[0];
    side = command ? 1 : 0;
    scenario = battleFor(battle, side);
    $('side').replaceChildren(new Option(battle.friendly, '0'), new Option(battle.enemy, '1'));
    $('side').value = String(side);
    // Any battle but the guided one ends the guide.
    if (!drill && coach && !coach.offer) closeCoach();
    engine = new BattleEngine({...scenario, difficulty: drill ? 'drill' : $('difficulty').value}, total);
    running = false; started = false; replayMode = false; replayPlaying = false;
    selected.clear(); groups.clear(); accumulator = 0; replayCursor = 0; replayTime = 0;
    lastEvent = null; hoverId = null; selectionRect = null; facingPreview = null; zoomPending = 1; panX = panY = 0;
    lastClick = {id: null, time: 0};
    snapshots = [engine.snapshot()]; nextSnapshot = RECORD_INTERVAL;
    if (audio) { audio.reset(); audio.setStyle(engine.formations.some(f => f.weapon === 'musket') ? 'bugle' : 'horn'); }
    $('replay-tray').hidden = true; $('result-card').hidden = true; $('hover-tip').hidden = true;
    $('army-size').value = total;
    for (const [stance, label] of [['square', 'Square · muskets'], ['shieldwall', 'Shield wall']]) {
      const option = $('formation-select').querySelector(`option[value="${stance}"]`);
      const available = engine.formations.some(f => f.team === 0 && canTake(f, stance));
      option.hidden = !available; option.disabled = !available; option.textContent = label;
    }
    $('formation-select').value = 'line';
    const copy = {'era': scenario.era, 'battle-name': scenario.name, 'location': scenario.location, 'commander': scenario.commander, 'army-name': scenario.friendly, 'briefing': scenario.briefing, 'history': scenario.history, 'friendly-label': scenario.friendly.toUpperCase(), 'enemy-label': scenario.enemy.toUpperCase(), 'map-kicker': scenario.war, 'map-title': scenario.mapTitle,
      'objective-text': scenario.objective || 'Break the opposing army\'s morale.'};
    Object.entries(copy).forEach(([id, text]) => $(id).textContent = text);
    const palette = (BattleRenderer.PALETTES || {})[scenario.id];
    if (palette) {
      document.documentElement.style.setProperty('--friendly', palette.teams[side].main);
      document.documentElement.style.setProperty('--enemy', palette.teams[1 - side].main);
    }
    renderer.setScenario(scenario, engine.terrain); renderer.setFormations(engine.formations); renderer.resetView();
    $('event-feed').replaceChildren(); setBriefing(true);
    createCards(); updateUI();
    // A read-only status surface for browser verification and diagnostics.
    window.fieldCommand = {
      get engine() { return engine; }, get renderer() { return renderer; },
      get selected() { return [...selected]; }, get running() { return running; },
      get recordingLength() { return snapshots.length; }, get replayMode() { return replayMode; },
      get replayCursor() { return replayCursor; }, get hoverId() { return hoverId; },
      get audio() { return audio; }, get soundOn() { return soundOn; }, get side() { return side; },
      get coach() { return coach ? {...coach, steps: COACH.length} : null; }
    };
  }

  function selectIds(ids, additive = false) {
    if (replayMode || engine.winner) return;
    if (!additive) selected.clear();
    ids.forEach(id => { if (additive && selected.has(id)) selected.delete(id); else selected.add(id); });
    if (ids.length) cue('select');
    $('map-hint').hidden = true;
    updateUI();
  }

  function all() {
    if (replayMode || engine.winner) return;
    selectIds(engine.formations.filter(f => f.team === 0 && isViable(f)).map(f => f.id));
  }

  function requireSelection() {
    if (replayMode) { toast('Return to battle to issue orders.'); return false; }
    if (engine.winner) return false;
    for (const id of selected) if (!isViable(engine.formations.find(f => f.id === id))) selected.delete(id);
    if (!selected.size) { toast('Select a formation first, or press A to select all.'); return false; }
    return true;
  }

  function command(action) {
    if (!requireSelection()) return;
    if (action === 'hold') { engine.hold([...selected]); cue('order'); toast(`${selected.size} formation${selected.size > 1 ? 's' : ''} holding position.`); }
    if (action === 'charge') { engine.charge([...selected]); cue('charge'); toast('Charge ordered. Cavalry moves fastest.'); }
    if (action === 'move') toast('Right-click or click open ground to move. Click an enemy to attack.');
    updateUI();
  }

  // Move to a point, or attack the enemy formation under it.
  function issueOrder(world, hit, options = {}) {
    if (!requireSelection()) return;
    const target = hit && hit.team === 1 ? hit : null;
    if (!target && engine.terrain && engine.terrain.sample(world.x, world.y).blocked) { toast('Deep water blocks movement. Choose a bank or marked ford.'); return; }
    engine.order([...selected], world.x, world.y, target ? target.id : null, options);
    cue('order');
    const queued = options.queue ? 'Queued: ' : '';
    toast(target ? `${queued}${target.status === 'routing' ? 'Pursue' : 'Attack'} ${target.name}.`
      : `${queued}${Number.isFinite(options.facing) ? 'Move and face ordered' : 'Move ordered'}${running ? '.' : ' · starts when the battle runs.'}`);
    updateUI();
  }

  function toggleRunning() {
    if (replayMode) {
      if (replayCursor >= snapshots.length - 1) setReplayTime(0);
      replayPlaying = !replayPlaying; updateUI(); return;
    }
    if (engine.winner) return;
    if (coach && !coach.offer && !started && COACH[coach.step].setup) { toast('Finish this step first, or skip the guide.'); return; }
    running = !running; accumulator = 0;
    if (coach && coach.offer) { store('fc-guide', 'skipped'); closeCoach(); }
    if (!started) { started = true; setBriefing(false); $('map-hint').hidden = true; cue('begin'); }
    else cue('pause');
    updateUI();
    if (!running) toast('Tactical pause. You can still give orders.');
  }

  // ----- The guided first battle: Cannae as Carthage, one order at a time. -----
  const coarse = !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  const press = coarse ? 'Tap' : 'Click', aim = coarse ? 'tap' : 'right-click';
  const HORSE = [6, 0, 5, 11], CENTRE = [2, 3], WINGS = [1, 4, 9, 8];
  const unit = id => engine.formations[id];
  const alive = ids => ids.filter(id => isViable(unit(id)));
  // Has this formation been sent against an enemy (of a given arm)?
  const sent = (id, type) => { const f = unit(id), t = f && f.targetId != null ? unit(f.targetId) : null; return !!t && t.team === 1 && ['attack', 'charge'].includes(f.command) && (!type || t.type === type); };
  const foes = type => engine.formations.filter(f => f.team === 1 && isViable(f) && f.type === type);
  const rearRank = () => foes('infantry').sort((a, b) => a.y - b.y).slice(0, 3).map(f => f.id);
  const COACH = [
    { title: 'Pick your horsemen', setup: true, marks: () => [6], done: () => selected.has(6) || sent(6, 'cavalry'),
      body: () => `Your cavalry waits on both wings. ${press} <b>Hasdrubal’s cavalry</b>, ringed in gold on your far left.` },
    { title: 'Send them at the Roman horse', setup: true, marks: () => [12], done: () => sent(6, 'cavalry'),
      body: () => `Now ${aim} the <b>Roman cavalry</b> facing them. A red line marks an attack order.` },
    { title: 'Send the rest of your horse', setup: true, marks: () => [...alive(HORSE).filter(id => !sent(id, 'cavalry')), ...foes('cavalry').map(f => f.id)],
      done: () => alive(HORSE).every(id => sent(id, 'cavalry')), note: () => `${HORSE.filter(id => sent(id, 'cavalry')).length} of 4 sent`,
      body: () => `Give your other three cavalry formations the same order. Each should attack the enemy horse on its own wing.${coarse ? '' : ' Hold <b>Shift</b> while clicking to select several at once.'}` },
    { title: 'Brace the centre', setup: true, marks: () => alive(CENTRE).filter(id => unit(id).stance !== 'shieldwall'), ui: 'formation-select',
      done: () => alive(CENTRE).every(id => unit(id).stance === 'shieldwall'),
      body: () => 'The legions will strike your centre first. Select <b>Gallic warriors</b> and <b>Iberian swords</b>, then choose <b>Shield wall</b> in the Formation menu. A shield wall gives ground slowly.' },
    { title: 'Begin', marks: () => [], ui: 'play-button', done: () => engine.time > 0,
      body: () => `Everyone else holds for now, which is what you want: let Rome come to you. Press <b>Begin battle</b>${coarse ? '' : ' or <b>Space</b>'}.` },
    { title: 'Let them come', marks: () => [], runs: true, done: () => CENTRE.some(id => unit(id).engaged || !isViable(unit(id))) || engine.time > 75,
      body: () => `The bars under each banner show strength and morale. ${coarse ? 'The pause button' : '<b>Space</b>'} stops the clock at any time, and you can give orders while paused. The guide will pause for you when it is time to act.` },
    { title: 'Close the wings', pause: true, marks: () => alive(WINGS).filter(id => !sent(id)), ui: 'charge-order',
      done: () => alive(WINGS).every(id => sent(id)), note: () => `${WINGS.filter(id => sent(id)).length} of ${WINGS.length} committed`,
      body: () => coarse ? 'The legions are stuck on your shield wall. Swing the wings in: select <b>Libyan spears</b>, <b>African veterans</b> and both reserves in turn, and press <b>Charge</b> for each.'
        : 'The legions are stuck on your shield wall. Swing the wings in: select <b>Libyan spears</b>, <b>African veterans</b> and both reserves, then press <b>Charge</b> (<b>C</b>).' },
    { title: 'Hold on', marks: () => [], runs: true, done: () => !foes('cavalry').length || engine.time > 130,
      body: () => 'Your wings are closing. Out on the flanks your horse is fighting theirs. When the Roman cavalry breaks, you will send yours into the rear of the legions.' },
    { title: 'Strike from behind', pause: true, marks: () => [...alive(HORSE).filter(id => !sent(id, 'infantry')), ...rearRank()],
      done: () => { const live = alive(HORSE); return !foes('infantry').length || live.filter(id => sent(id, 'infantry')).length >= Math.ceil(live.length / 2); },
      body: () => `${foes('cavalry').length ? 'Time to commit your horse.' : 'The Roman horse has fled.'} ${coarse ? 'Double-tap' : 'Double-click'} a cavalry formation to select all your horse, then ${aim} a legion in the <b>Roman rear rank</b>. A charge into the back of a fighting line breaks it fast.` },
    { title: 'Break their will', marks: () => [], runs: true, done: () => !!engine.winner,
      body: () => 'Routed formations run for their camp. An army collapses once two-thirds of it is gone or broken. Keep the pressure on: pause and redirect any formation that stands idle.' }
  ];
  function coachTarget(id) {
    document.querySelectorAll('.coach-target').forEach(node => node.classList.remove('coach-target'));
    if (id) $(id).classList.add('coach-target');
  }
  function closeCoach() {
    coach = null; coachTarget(null); $('coach').hidden = true; map.classList.remove('guided');
  }
  function showCoach(kicker, title, body, actions) {
    $('coach').hidden = false; $('map-hint').hidden = true;
    map.classList.toggle('guided', !actions);
    $('coach-step').textContent = kicker; $('coach-title').textContent = title; $('coach-body').innerHTML = body;
    $('coach-actions').hidden = !actions; $('coach-note').hidden = true;
    $('coach-skip').hidden = !!actions; $('coach-skip').textContent = coach && coach.over ? 'Close' : 'Skip guide';
  }
  function offerCoach() {
    coach = {offer: true};
    showCoach('FIRST BATTLE?', 'Learn the orders that win', 'A guided battle of about three minutes: Cannae, against a slow opponent. It covers selecting, attacking, formations and the flank charge.', true);
  }
  function startCoach() {
    document.querySelectorAll('dialog[open]').forEach(dialog => dialog.close());
    $('settings').classList.remove('open');
    coach = {step: 0, entered: false, held: false, over: false};
    loadBattle('cannae', undefined, 0, true);
    store('fc-guide', 'started');
    coachTick();
  }
  function coachMarks() { return coach && !coach.offer && !coach.over && !replayMode ? COACH[coach.step].marks() : null; }
  function coachTick() {
    if (!coach || coach.offer || coach.over) return;
    while (coach.step < COACH.length && COACH[coach.step].done()) { coach.step++; coach.entered = false; }
    if (coach.step >= COACH.length) {
      coach.over = true; coach.step = COACH.length - 1; coachTarget(null); store('fc-guide', 'done');
      const won = engine.winner === 'friendly';
      showCoach('GUIDED BATTLE · COMPLETE', won ? 'That is the whole game' : 'Rome held this time',
        won ? 'Hold the centre, win the wings, strike the rear. Every battle here rewards the same habits. Try Cannae again against a Seasoned opponent, or switch sides and command Rome.'
          : 'The same plan works with quicker orders. Restart the guided battle from the field guide, or try again on your own.');
      return;
    }
    const step = COACH[coach.step];
    if (!coach.entered) {
      coach.entered = true;
      // The guide stops the clock for a decision and starts it again once the order is given.
      const held = coach.held && !running && !engine.winner;
      if (step.pause) { if (running) { running = false; accumulator = 0; cue('pause'); coach.held = true; } else coach.held = held; }
      else { if (held) { running = true; accumulator = 0; toast('Orders given. The battle resumes.'); } coach.held = false; }
      showCoach(`GUIDED BATTLE · ${coach.step + 1} OF ${COACH.length}`, step.title, step.body());
      coachTarget(step.ui || null);
      updateUI();
    }
    const note = step.note ? step.note() : step.runs && started && !running && !engine.winner ? `Paused. Press ${coarse ? 'the play button' : 'Space'} to carry on.` : '';
    if ($('coach-note').textContent !== note) $('coach-note').textContent = note;
    $('coach-note').hidden = !note;
  }

  function recordSnapshot(force = false) {
    if (engine.time >= nextSnapshot || force) {
      if (!force || engine.time > snapshots[snapshots.length - 1].time + .001) snapshots.push(engine.snapshot());
      nextSnapshot = (Math.floor(engine.time / RECORD_INTERVAL) + 1) * RECORD_INTERVAL;
    }
  }

  // Strength of both armies over the battle, with a crosshair readout.
  function drawResultChart() {
    const host = $('result-chart'), W = 472, H = 132, left = 42, right = 14, top = 10, bottom = 22;
    const stride = Math.max(1, Math.ceil(snapshots.length / 160));
    const data = snapshots.filter((_, i) => i % stride === 0 || i === snapshots.length - 1)
      .map(s => ({t: s.time, a: s.friendlyActive || 0, b: s.enemyActive || 0}));
    const peak = Math.max(1, ...data.map(d => Math.max(d.a, d.b))), span = Math.max(1, data[data.length - 1].t);
    const step = Math.pow(10, Math.floor(Math.log10(peak))), top3 = Math.ceil(peak / step) * step;
    const x = t => left + (W - left - right) * t / span, y = v => top + (H - top - bottom) * (1 - v / top3);
    const line = key => data.map((d, i) => `${i ? 'L' : 'M'}${x(d.t).toFixed(1)} ${y(d[key]).toFixed(1)}`).join('');
    const end = data[data.length - 1], upper = end.a >= end.b ? 'a' : 'b';
    const names = {a: scenario.friendly, b: scenario.enemy}, colors = {a: 'var(--friendly)', b: 'var(--enemy)'};
    // End labels stay inside the plot and clear of each other.
    const lower = upper === 'a' ? 'b' : 'a', labelY = {};
    labelY[lower] = Math.min(H - bottom - 6, y(end[lower]) + 15);
    labelY[upper] = Math.max(top + 9, Math.min(y(end[upper]) - 8, labelY[lower] - 13));
    const grid = [0, .5, 1].map(f => `<line x1="${left}" x2="${W - right}" y1="${y(top3 * f)}" y2="${y(top3 * f)}" stroke="rgba(236,229,208,${f ? .09 : .25})"/><text x="${left - 6}" y="${y(top3 * f) + 3.5}" text-anchor="end">${format(top3 * f)}</text>`).join('');
    const ticks = [0, .5, 1].map(f => `<text x="${x(span * f)}" y="${H - 6}" text-anchor="${f === 0 ? 'start' : f === 1 ? 'end' : 'middle'}">${clock(span * f)}</text>`).join('');
    const series = ['a', 'b'].map(key => `<path d="${line(key)}" fill="none" stroke="${colors[key]}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${x(end.t)}" cy="${y(end[key])}" r="4" fill="${colors[key]}" stroke="#171c21" stroke-width="2"/><text class="label" x="${x(end.t) - 9}" y="${labelY[key]}" text-anchor="end">${names[key]} ${format(end[key])}</text>`).join('');
    host.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Soldiers still fighting over time for ${names.a} and ${names.b}">${grid}${ticks}${series}<g class="cross" visibility="hidden"><line y1="${top}" y2="${H - bottom}" stroke="rgba(236,229,208,.5)"/><circle r="4" fill="${colors.a}" stroke="#171c21" stroke-width="2"/><circle r="4" fill="${colors.b}" stroke="#171c21" stroke-width="2"/></g></svg><div class="chart-tip" hidden></div>`;
    $('result-legend').innerHTML = `<span><i style="background:${colors.a}"></i>${names.a}</span><span><i style="background:${colors.b}"></i>${names.b}</span>`;
    const svg = host.querySelector('svg'), cross = host.querySelector('.cross'), tip = host.querySelector('.chart-tip');
    const [rule, dotA, dotB] = cross.children;
    svg.onpointermove = event => {
      const box = svg.getBoundingClientRect(), px = (event.clientX - box.left) / box.width * W;
      const time = Math.max(0, Math.min(span, (px - left) / (W - left - right) * span));
      const d = data.reduce((best, item) => Math.abs(item.t - time) < Math.abs(best.t - time) ? item : best, data[0]);
      rule.setAttribute('x1', x(d.t)); rule.setAttribute('x2', x(d.t));
      dotA.setAttribute('cx', x(d.t)); dotA.setAttribute('cy', y(d.a)); dotB.setAttribute('cx', x(d.t)); dotB.setAttribute('cy', y(d.b));
      cross.setAttribute('visibility', 'visible');
      tip.hidden = false;
      tip.innerHTML = `${clock(d.t)} · <i style="background:${colors.a}"></i>${format(d.a)} · <i style="background:${colors.b}"></i>${format(d.b)}`;
      tip.style.left = `${Math.min(box.width - 150, Math.max(0, x(d.t) / W * box.width + 8))}px`;
    };
    svg.onpointerleave = () => { cross.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  }

  function finishBattle() {
    running = false; recordSnapshot(true);
    const stats = engine.getStats(), won = engine.winner === 'friendly';
    const ours = stats.friendlyInitial - stats.friendly, theirs = stats.enemyInitial - stats.enemy;
    const ourShare = ours / Math.max(1, stats.friendlyInitial), theirShare = theirs / Math.max(1, stats.enemyInitial);
    $('result-kicker').textContent = won ? 'THE FIELD IS WON' : engine.winner === 'draw' ? 'NEITHER SIDE GIVES WAY' : 'THE FIELD FALLS SILENT';
    $('result-title').textContent = engine.winner === 'draw' ? 'A hard-fought draw' : !won ? 'Your army retreats.'
      : ourShare < .12 ? 'A decisive victory.' : ourShare > theirShare ? 'A costly victory.' : 'The field is yours.';
    $('result-description').textContent = `${stats.resultReason !== 'time_limit' ? '' : ['agincourt', 'waterloo'].includes(scenario.id) ? (won ? 'The day ended with your line unbroken. ' : 'The day ended and their line still stood. ') : 'Time limit reached; remaining strength and held ground decide the field. '}${clock(engine.time)} on the field. ${format(stats.friendly)} of your ${format(stats.friendlyInitial)} soldiers survived, including those who retreated.`;
    const mine = engine.formations.filter(f => f.team === 0), foes = engine.formations.filter(f => f.team === 1);
    const best = mine.reduce((a, b) => (b.kills || 0) > (a.kills || 0) ? b : a, mine[0]);
    const broken = list => list.filter(f => !isViable(f)).length;
    $('result-stats').innerHTML = `<div><span>Your losses</span><b>${format(ours)}</b><small>${Math.round(ourShare * 100)}% of the army</small></div>
      <div><span>${scenario.enemy} losses</span><b>${format(theirs)}</b><small>${Math.round(theirShare * 100)}% of the army</small></div>
      <div><span>Formations broken</span><b>${broken(foes)} / ${foes.length}</b><small>yours: ${broken(mine)} / ${mine.length}</small></div>
      <div><span>Hardest fighters</span><b>${format(best.kills || 0)}</b><small></small></div>`;
    $('result-stats').lastElementChild.querySelector('small').textContent = best.name;
    drawResultChart();
    cue(won ? 'victory' : engine.winner === 'draw' ? 'draw' : 'defeat');
    $('result-card').hidden = false;
    selected.clear(); updateUI();
  }

  function openReplay() {
    if (snapshots.length < 2) return;
    savedRunning = running; running = false; replayMode = true; replayPlaying = true; replayCursor = 0; replayTime = 0;
    if (audio) audio.reset();
    $('result-card').hidden = true; $('replay-tray').hidden = false;
    $('replay-scrub').max = snapshots.length - 1;
    updateUI();
  }

  function exitReplay() {
    replayMode = false; replayPlaying = false; running = savedRunning && !engine.winner;
    if (audio) audio.reset();
    $('replay-tray').hidden = true;
    if (engine.winner) $('result-card').hidden = false;
    accumulator = 0; updateUI();
  }

  function updateUI() {
    const formations = currentFormations();
    const stats = replayMode ? snapshots[Math.floor(replayCursor)] : engine.getStats();
    const friendly = formations.filter(f => f.team === 0).reduce((s, f) => s + f.count, 0);
    const enemy = formations.filter(f => f.team === 1).reduce((s, f) => s + f.count, 0);
    $('friendly-count').textContent = format(friendly); $('enemy-count').textContent = format(enemy);
    $('friendly-count').title = 'Surviving soldiers, including formations in retreat';
    $('enemy-count').title = 'Surviving soldiers, including formations in retreat';
    $('balance-fill').style.width = `${100 * friendly / Math.max(1, friendly + enemy)}%`;
    $('battle-clock').textContent = clock(replayMode ? replayTime : stats.time);
    $('phase-label').textContent = replayMode ? 'Battle replay' : engine.winner ? 'Battle complete' : running ? 'In battle' : started ? 'Tactical pause' : 'Deployment';
    $('phase-dot').classList.toggle('running', running || replayPlaying);
    $('play-label').textContent = replayMode ? (replayPlaying ? 'Pause replay' : 'Play replay') : running ? 'Pause battle' : engine.winner ? 'Battle complete' : started ? 'Resume battle' : 'Begin battle';
    $('play-button').querySelector('.icon').innerHTML = icon(running || (replayMode && replayPlaying) ? 'pause' : 'play');
    $('play-button').disabled = !!engine.winner && !replayMode;
    $('replay-button').disabled = snapshots.length < 2 || replayMode;
    const selectedFormations = formations.filter(f => selected.has(f.id) && isViable(f));
    $('selection-info').textContent = replayMode ? 'Watching your recorded battle' : selectedFormations.length ? `${selectedFormations.length === 1 ? selectedFormations[0].name : selectedFormations.length + ' selected'} · ${format(selectedFormations.reduce((s, f) => s + f.count, 0))} soldiers` : 'Select a formation to give an order';
    updateCondition(selectedFormations);
    for (const f of formations.filter(f => f.team === 0)) {
      const card = cardNodes.get(f.id), chosen = selected.has(f.id) && !replayMode, fighting = isViable(f);
      card.classList.toggle('selected', chosen);
      card.classList.toggle('routing', f.status === 'routing'); card.classList.toggle('defeated', f.status === 'defeated'); card.classList.toggle('away', !!f.away);
      card.classList.toggle('engaged', fighting && !!f.engaged); card.classList.toggle('flanked', fighting && !!f.flanked);
      card.classList.toggle('shaken', f.morale < 55 && f.morale >= 32); card.classList.toggle('wavering', f.morale < 32);
      card.setAttribute('aria-pressed', String(chosen));
      card.setAttribute('aria-label', `${f.name}, ${format(f.count)} soldiers, ${f.status}, morale ${Math.round(f.morale)} percent`);
      card.title = `${f.name} · ${f.label || unitRole(f)}\nMorale ${Math.round(f.morale)}% · Cohesion ${Math.round(f.cohesion ?? 100)}% · Fatigue ${Math.round(f.fatigue || 0)}%\n${f.status} · ${f.terrain || 'Open ground'}\nShift-click to add to selection`;
      card.querySelector('.unit-count').textContent = format(f.count);
      card.querySelector('.unit-status').textContent = f.away ? `Arrives ${clock(f.arrives)}` : f.status === 'defeated' ? (f.fled ? 'Fled' : 'Destroyed')
        : fighting && f.flanked ? (f.flanked > 1 ? 'Attacked in rear' : 'Flanked') : fighting && f.engaged ? 'Fighting' : f.status === 'holding' ? (f.label || unitRole(f)) : f.status;
      card.querySelector('.strength-track span').style.width = `${Math.max(0, Math.min(100, 100 * f.count / Math.max(1, f.initial)))}%`;
      card.querySelector('.morale-track span').style.width = `${Math.max(0, Math.min(100, f.morale))}%`;
      card.disabled = replayMode || !!engine.winner;
      const group = [...groups].find(([, ids]) => ids.includes(f.id));
      let tag = card.querySelector('.group-tag');
      if (group && !tag) { tag = document.createElement('span'); tag.className = 'group-tag'; card.append(tag); }
      if (tag) { if (group) tag.textContent = group[0]; else tag.remove(); }
    }
    for (const id of ['move-order', 'hold-order', 'charge-order', 'formation-select', 'select-all']) $(id).disabled = replayMode || !!engine.winner;
    if (selectedFormations.length === 1) $('formation-select').value = selectedFormations[0].stance;
    if (replayMode) {
      $('replay-scrub').value = Math.floor(replayCursor);
      $('replay-time').textContent = clock(replayTime);
      $('replay-play').innerHTML = icon(replayPlaying ? 'pause' : 'play');
      $('replay-play').setAttribute('aria-label', replayPlaying ? 'Pause recording' : 'Play recording');
    }
  }

  function updateCondition(formations) {
    const show = formations.length && !replayMode;
    $('condition-panel').hidden = !show; $('condition-empty').hidden = !!show;
    if (!show) return;
    const weight = formations.reduce((n, f) => n + f.count, 0) || 1;
    const average = (key, def) => formations.reduce((n, f) => n + (f[key] ?? def) * f.count, 0) / weight;
    $('condition-name').textContent = formations.length === 1 ? formations[0].name : `${formations.length} formations`;
    $('condition-label').textContent = formations.length === 1 ? `${formations[0].label || unitRole(formations[0])}${formations[0].general ? ' · General' : ''}` : `${format(weight)} soldiers`;
    for (const [name, def] of [['morale', 100], ['cohesion', 100], ['fatigue', 0]]) {
      const value = Math.max(0, Math.min(100, average(name, def)));
      $('condition-' + name).textContent = Math.round(value) + '%';
      $('condition-' + name + '-bar').style.width = value + '%';
    }
    const ranged = formations.filter(f => f.maxAmmo > 0);
    $('condition-ammo').textContent = ranged.length ? `${Math.min(...ranged.map(f => f.ammo))} volleys${ranged.length > 1 ? ' minimum' : ' left'}` : 'Melee weapons';
    const reload = ranged.length ? Math.max(...ranged.map(f => (f.reload || 0) * (1 + (f.fatigue || 0) * .006))) : 0;
    $('condition-reload').textContent = ranged.length ? (reload > .1 ? `Reloading · ${reload.toFixed(1)}s` : ranged.every(f => f.ammo <= 0) ? 'Out of ammunition' : 'Ready to fire') : formations.length === 1 ? unitRole(formations[0]) : 'Mixed formations';
    const terrains = new Set(formations.map(f => f.terrain || 'Open ground'));
    $('condition-terrain').textContent = terrains.size === 1 ? [...terrains][0] : 'Mixed terrain';
    const cover = Math.round(average('cover', 0) * 100), elevation = Math.round(average('elevation', 0));
    $('condition-cover').textContent = `${cover ? cover + '% cover' : 'No cover'} · ${elevation} m elevation`;
    const fatigue = average('fatigue', 0), cohesion = average('cohesion', 100);
    $('condition-advice').textContent = formations.some(f => f.flanked > 1) ? 'Attacked from behind. Break contact or bring help before the ranks give way.'
      : formations.some(f => f.flanked) ? 'Taken in the flank. Support this formation or turn it to face the threat.'
      : fatigue > 60 ? 'Tired troops lose speed and fighting strength. Hold away from combat to recover.'
      : cohesion < 55 ? 'Ranks are disordered. Give this formation time to regroup.'
      : ranged.length && ranged.every(f => f.ammo <= 0) ? 'Ammunition is spent. Protect this formation or use it in close combat.'
      : formations.some(f => f.stakes && !f.staked) ? 'These archers have left their stakes and cavalry can ride them down. March back to the stakes to stand behind them again.'
      : formations.some(f => f.staked) ? 'Planted stakes stop a cavalry charge from the front. They stay behind if this formation moves.'
      : formations.some(f => f.stance === 'shieldwall') ? 'Shields locked: strong to the front and against arrows, but slow. The flanks stay exposed.'
      : formations.some(f => f.terrainType === 'forest') ? 'Woodland provides cover, but slows movement and disrupts cavalry.'
      : formations.some(f => f.type === 'artillery') ? 'Guns need a clear firing lane. Protect their crews from cavalry.'
      : formations.some(f => f.type === 'cavalry') ? 'Build speed before contact and strike a flank or rear. Steady spearmen will stop a frontal charge.'
      : formations.some(f => f.general) ? 'Your general steadies troops nearby. If this formation breaks, the whole army feels it.'
      : 'Fight to the front. Keep your flanks covered and rest tired troops.';
  }

  // Friendly formations must be fit to take orders; broken enemies can still be pursued.
  function hitFormation(x, y) {
    let best = null, bestDistance = Infinity;
    const screen = renderer.worldToScreen(x, y);
    const candidates = engine.formations.filter(f => f.team === 0 ? isViable(f) : isPresent(f));
    for (const f of candidates) {
      const p = renderer.worldToScreen(f.x, f.y), a = f.angle + Math.PI / 2;
      const halfH = (Math.abs(Math.sin(a)) * f.width + Math.abs(Math.cos(a)) * f.depth) * renderer.scale / 2;
      const flagY = p.y - Math.max(14, halfH + 7);
      const d = Math.hypot(screen.x - p.x, screen.y - flagY);
      if (Math.abs(screen.x - p.x) <= 18 && Math.abs(screen.y - flagY) <= 15 && d < bestDistance) { best = f; bestDistance = d; }
    }
    if (best) return best;
    for (const f of candidates) {
      const dx = x - f.x, dy = y - f.y;
      const cos = Math.cos(f.angle), sin = Math.sin(f.angle);
      const localX = cos * dx + sin * dy;
      const localY = -sin * dx + cos * dy;
      // Formation fronts are perpendicular to the direction of travel.
      const d = Math.hypot(dx, dy), slack = Math.min(24, 10 / renderer.scale + 4);
      if (Math.abs(localX) < f.depth / 2 + slack && Math.abs(localY) < f.width / 2 + slack && d < bestDistance) { best = f; bestDistance = d; }
    }
    return best;
  }

  // Where each selected formation would stand if sent to a point facing a given way.
  function previewFacing(world, angle) {
    const units = engine.formations.filter(f => selected.has(f.id) && isViable(f));
    if (!units.length) return null;
    const cx = units.reduce((n, f) => n + f.x, 0) / units.length, cy = units.reduce((n, f) => n + f.y, 0) / units.length;
    const scale = Math.min(1, 450 / Math.max(1, ...units.map(f => Math.abs(f.x - cx))), 180 / Math.max(1, ...units.map(f => Math.abs(f.y - cy))));
    const mean = Math.atan2(units.reduce((n, f) => n + Math.sin(f.angle), 0), units.reduce((n, f) => n + Math.cos(f.angle), 0));
    const turn = units.length > 1 ? wrap(angle - mean) : 0, cos = Math.cos(turn), sin = Math.sin(turn);
    return {angle, items: units.map(f => {
      const ox = (f.x - cx) * scale, oy = (f.y - cy) * scale;
      return {x: world.x + ox * cos - oy * sin, y: world.y + ox * sin + oy * cos, width: f.width, depth: f.depth};
    })};
  }

  function showHover(event) {
    const tip = $('hover-tip');
    if (replayMode || event.target.closest('.hud,button')) { hoverId = null; tip.hidden = true; map.classList.remove('hovering'); return; }
    const world = renderer.screenToWorld(event.clientX, event.clientY), hit = hitFormation(world.x, world.y);
    hoverId = hit ? hit.id : null;
    map.classList.toggle('hovering', !!hit);
    tip.hidden = !hit;
    if (!hit) return;
    const state = hit.status === 'routing' ? 'Routing' : hit.flanked ? (hit.flanked > 1 ? 'Attacked in rear' : 'Flanked') : hit.engaged ? 'Fighting' : hit.status[0].toUpperCase() + hit.status.slice(1);
    tip.replaceChildren();
    const name = document.createElement('b'), kind = document.createElement('span'), mood = document.createElement('span'), bar = document.createElement('span');
    name.textContent = `${hit.general ? '★ ' : ''}${hit.name}`;
    kind.textContent = `${hit.label || unitRole(hit)} · ${format(hit.count)} men`;
    mood.textContent = `${state} · ${moraleWord(hit)}${hit.team === 0 ? ` (${Math.round(hit.morale)}%)` : ''}`;
    bar.className = 'tip-bar'; bar.innerHTML = '<i></i>';
    bar.firstChild.style.width = `${Math.max(0, Math.min(100, hit.morale))}%`;
    bar.firstChild.style.background = hit.morale >= 55 ? 'var(--good)' : hit.morale >= 32 ? 'var(--warn)' : 'var(--bad)';
    tip.append(name, kind, mood, bar);
    const box = map.getBoundingClientRect();
    tip.style.left = `${Math.min(box.width - 260, Math.max(8, event.clientX - box.left + 16))}px`;
    tip.style.top = `${Math.min(box.height - 90, Math.max(8, event.clientY - box.top + 18))}px`;
  }

  const touches = new Map(); let pinch = null, deployPreview = null;
  const DEPLOY_REASON = {zone: 'Outside the deployment zone.', water: 'A formation cannot deploy in deep water.', overlap: 'Formations cannot share the same ground.', late: 'The battle has begun. Give orders instead.'};
  // Before the battle, where the dragged formations would stand, and whether they may.
  function previewDeploy(ids, dx, dy, angle) {
    const items = ids.map(id => engine.formations[id]).filter(isViable)
      .map(f => ({id: f.id, x: f.x + dx, y: f.y + dy, angle: angle == null ? f.angle : angle, width: f.width, depth: f.depth}));
    return items.length ? {items, problem: engine.deployProblem(items)} : null;
  }
  function commitDeploy(preview) {
    const problem = engine.deploy(preview.items);
    if (problem) { toast(DEPLOY_REASON[problem] || 'That ground cannot be used.'); return false; }
    snapshots = [engine.snapshot()]; nextSnapshot = RECORD_INTERVAL;
    cue('deploy'); $('map-hint').hidden = true;
    return true;
  }
  map.addEventListener('pointerdown', event => {
    if (event.target.closest('.hud,button,input,select,a')) return;
    map.focus({preventScroll: true});
    const rect = map.getBoundingClientRect(), touch = event.pointerType === 'touch';
    if (touch) {
      touches.set(event.pointerId, {x: event.clientX, y: event.clientY});
      if (touches.size === 2) {
        // A second finger turns the gesture into pinch zoom.
        const [a, b] = [...touches.values()];
        pinch = {d: Math.hypot(a.x - b.x, a.y - b.y), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2};
        pointer = null; selectionRect = null; facingPreview = null; deployPreview = null; map.classList.remove('placing');
        map.setPointerCapture(event.pointerId); event.preventDefault();
        return;
      }
    }
    const ordering = !replayMode && !engine.winner && selected.size > 0, world = renderer.screenToWorld(event.clientX, event.clientY);
    const usual = event.button === 1 || event.altKey || replayMode ? 'pan' : event.button === 2 ? (ordering ? 'face' : 'pan') : 'select';
    // Before the battle a drag that starts on one of your formations places it (left) or turns it (right).
    const own = usual !== 'pan' || event.button === 2 ? (() => { const hit = !replayMode && !event.altKey && engine.deploying ? hitFormation(world.x, world.y) : null; return hit && hit.team === 0 ? hit : null; })() : null;
    const grab = own && (event.button === 2 || event.button === 0 && (!touch || selected.has(own.id)));
    const mode = grab ? (event.button === 2 ? 'turn' : 'deploy') : usual;
    pointer = {id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, lastY: event.clientY,
      startX: event.clientX - rect.left, startY: event.clientY - rect.top, button: event.button, shift: event.shiftKey, touch, mode, usual, moved: false,
      units: grab ? (selected.has(own.id) ? [...selected] : [own.id]) : null, world};
    $('hover-tip').hidden = true;
    map.setPointerCapture(event.pointerId);
    event.preventDefault();
  });
  map.addEventListener('pointermove', event => {
    if (touches.has(event.pointerId)) touches.set(event.pointerId, {x: event.clientX, y: event.clientY});
    if (pinch) {
      if (touches.size < 2) return;
      const [a, b] = [...touches.values()], d = Math.hypot(a.x - b.x, a.y - b.y), x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
      renderer.pan(x - pinch.x, y - pinch.y);
      if (pinch.d > 8 && d > 8) renderer.zoomAt(x, y, d / pinch.d);
      pinch = {d, x, y};
      return;
    }
    if (!pointer) { if (event.pointerType !== 'touch') showHover(event); return; }
    if (pointer.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x, dy = event.clientY - pointer.y;
    if (Math.hypot(dx, dy) > 5) pointer.moved = true;
    if (pointer.moved) {
      if (pointer.mode === 'pan' || (pointer.touch && pointer.mode === 'select')) { renderer.pan(event.clientX - pointer.lastX, event.clientY - pointer.lastY); map.classList.add('panning'); }
      else if (pointer.mode === 'deploy') {
        const to = renderer.screenToWorld(event.clientX, event.clientY);
        // A click that wobbles a few pixels is still a click, not a redeployment.
        deployPreview = Math.hypot(dx, dy) > 12 ? previewDeploy(pointer.units, to.x - pointer.world.x, to.y - pointer.world.y) : null;
        map.classList.toggle('placing', !!deployPreview);
      } else if (pointer.mode === 'turn') {
        const to = renderer.screenToWorld(event.clientX, event.clientY), units = pointer.units.map(id => engine.formations[id]).filter(isViable);
        const cx = units.reduce((n, f) => n + f.x, 0) / (units.length || 1), cy = units.reduce((n, f) => n + f.y, 0) / (units.length || 1);
        deployPreview = Math.hypot(dx, dy) > 14 ? previewDeploy(pointer.units, 0, 0, Math.atan2(to.y - cy, to.x - cx)) : null;
      } else if (pointer.mode === 'face') {
        const to = renderer.screenToWorld(event.clientX, event.clientY);
        facingPreview = Math.hypot(dx, dy) > 14 ? previewFacing(pointer.world, Math.atan2(to.y - pointer.world.y, to.x - pointer.world.x)) : null;
      } else selectionRect = {x: pointer.startX, y: pointer.startY, w: dx, h: dy};
    }
    pointer.lastX = event.clientX; pointer.lastY = event.clientY;
  });
  map.addEventListener('pointerup', event => {
    touches.delete(event.pointerId);
    if (pinch) { if (!touches.size) pinch = null; return; }
    if (!pointer || pointer.id !== event.pointerId) return;
    const p = pointer; pointer = null;
    map.classList.remove('panning', 'placing');
    // A press on a formation that never became a drag is an ordinary click.
    if ((p.mode === 'deploy' || p.mode === 'turn') && !deployPreview) { p.mode = p.usual; p.moved = false; }
    if (!replayMode && !engine.winner) {
      if (p.mode === 'deploy' || p.mode === 'turn') {
        if (commitDeploy(deployPreview)) {
          if (!p.units.every(id => selected.has(id))) { selected.clear(); p.units.forEach(id => selected.add(id)); }
          toast(p.mode === 'turn' ? 'Facing set.' : p.units.length > 1 ? `${p.units.length} formations placed.` : `${engine.formations[p.units[0]].name} placed.`);
          updateUI();
        }
      } else if (p.mode === 'face') {
        if (facingPreview) issueOrder(p.world, null, {queue: p.shift, facing: facingPreview.angle});
        else if (!p.moved) issueOrder(p.world, hitFormation(p.world.x, p.world.y), {queue: p.shift});
      } else if (selectionRect) {
        const box = selectionRect, x1 = Math.min(box.x, box.x + box.w), x2 = Math.max(box.x, box.x + box.w), y1 = Math.min(box.y, box.y + box.h), y2 = Math.max(box.y, box.y + box.h);
        selectIds(engine.formations.filter(f => { const s = renderer.worldToScreen(f.x, f.y); return f.team === 0 && isViable(f) && s.x >= x1 && s.x <= x2 && s.y >= y1 && s.y <= y2; }).map(f => f.id), p.shift);
      } else if (!p.moved && p.mode === 'select') {
        const world = renderer.screenToWorld(event.clientX, event.clientY), hit = hitFormation(world.x, world.y);
        if (hit && hit.team === 0) {
          const again = lastClick.id === hit.id && event.timeStamp - lastClick.time < 380;
          lastClick = {id: hit.id, time: event.timeStamp};
          // A second quick click takes every formation of the same arm.
          if (again) selectIds(engine.formations.filter(f => f.team === 0 && isViable(f) && f.type === hit.type).map(f => f.id));
          else selectIds([hit.id], p.shift);
        } else issueOrder(world, hit, {queue: p.shift});
      }
    }
    selectionRect = null; facingPreview = null; deployPreview = null;
    if (map.hasPointerCapture(event.pointerId)) map.releasePointerCapture(event.pointerId);
  });
  map.addEventListener('pointercancel', event => { touches.delete(event.pointerId); if (!touches.size) pinch = null; pointer = null; selectionRect = null; facingPreview = null; deployPreview = null; map.classList.remove('panning', 'placing'); });
  map.addEventListener('pointerleave', () => { if (!pointer) { hoverId = null; $('hover-tip').hidden = true; } });
  map.addEventListener('contextmenu', event => event.preventDefault());
  map.addEventListener('wheel', event => {
    event.preventDefault();
    zoomPending *= Math.exp(-event.deltaY * .0015); zoomX = event.clientX; zoomY = event.clientY;
  }, {passive: false});

  function miniPan(event) {
    const box = mini.getBoundingClientRect();
    renderer.view.cx = Math.max(0, Math.min(1800, (event.clientX - box.left) / box.width * 1800));
    renderer.view.cy = Math.max(0, Math.min(1200, (event.clientY - box.top) / box.height * 1200));
  }
  mini.addEventListener('pointerdown', event => { mini.setPointerCapture(event.pointerId); miniPan(event); });
  mini.addEventListener('pointermove', event => { if (mini.hasPointerCapture(event.pointerId)) miniPan(event); });

  function centerZoom(factor) { const r = map.getBoundingClientRect(); renderer.zoomAt(r.left + r.width / 2, r.top + r.height / 2, factor); }
  function resetView() { zoomPending = 1; panX = panY = 0; renderer.resetView(); }
  function openDialog(id) {
    running = false; replayPlaying = false; accumulator = 0; updateUI(); $(id).showModal();
  }
  $('zoom-in').onclick = () => centerZoom(1.25); $('zoom-out').onclick = () => centerZoom(.8); $('reset-view').onclick = resetView;
  $('play-button').onclick = toggleRunning;
  $('restart').onclick = () => { if (coach && !coach.offer) { startCoach(); toast('Guided battle restarted.'); } else { loadBattle(scenario.id); toast('Battlefield reset. Your next move is unwritten.'); } };
  $('coach-go').onclick = () => { startCoach(); map.focus({preventScroll: true}); };
  $('guide-coach').onclick = () => { startCoach(); toast('Guided battle: Cannae, against a slow opponent.'); };
  $('coach-later').onclick = () => { store('fc-guide', 'skipped'); closeCoach(); $('map-hint').hidden = false; };
  $('coach-skip').onclick = () => { const over = coach && coach.over; store('fc-guide', over ? 'done' : 'skipped'); closeCoach(); if (!over) toast('Guide closed. You can restart it from the field guide.'); };
  $('army-size').onchange = () => { loadBattle(scenario.id); toast(`${format(+$('army-size').value)} soldiers ready. Battle reset.`); };
  $('side').onchange = () => { loadBattle(scenario.id, undefined, +$('side').value); toast(`You command ${scenario.friendly}. Battle reset.`); };
  $('switch-side').onclick = () => { loadBattle(scenario.id, undefined, 1 - side); toast(`You command ${scenario.friendly}. Battle reset.`); };
  $('difficulty').onchange = () => { loadBattle(scenario.id); toast(`${$('difficulty').selectedOptions[0].textContent} opponent. Battle reset.`); };
  $('select-all').onclick = all; $('move-order').onclick = () => command('move'); $('hold-order').onclick = () => command('hold'); $('charge-order').onclick = () => command('charge');
  $('inspect-selection').onclick = () => {
    const f = engine.formations.filter(f => selected.has(f.id) && isViable(f)); if (!f.length) return;
    zoomPending = 1; panX = panY = 0;
    renderer.view.cx = f.reduce((n, v) => n + v.x, 0) / f.length; renderer.view.cy = f.reduce((n, v) => n + v.y, 0) / f.length;
    renderer.view.zoom = f.length > 1 ? 3 : (f[0].initial > 1500 ? 12 : 10);
    toast('Close view. Scroll out or use Fit battlefield to return.');
  };
  $('formation-select').onchange = event => {
    if (!requireSelection()) return;
    const stance = event.target.value, ids = [...selected].filter(id => canTake(engine.formations.find(f => f.id === id), stance));
    if (!ids.length) { toast(stance === 'square' ? 'Square is available to musket infantry.' : 'Only sword and spear infantry can lock shields.'); event.target.value = 'line'; return; }
    engine.setFormation(ids, stance);
    toast(`${stance === 'shieldwall' ? 'Shield wall' : stance[0].toUpperCase() + stance.slice(1) + ' formation'} ordered${ids.length < selected.size ? ' where possible' : ''}.`); updateUI();
  };
  document.querySelectorAll('[data-speed]').forEach(button => button.onclick = () => { speed = +button.dataset.speed; document.querySelectorAll('[data-speed]').forEach(b => { b.classList.toggle('active', b === button); b.setAttribute('aria-pressed', String(b === button)); }); });
  $('replay-button').onclick = openReplay; $('result-replay').onclick = openReplay; $('exit-replay').onclick = exitReplay;
  $('result-reset').onclick = () => loadBattle(scenario.id);
  $('result-next').onclick = () => { const next = BATTLES[(BATTLES.findIndex(s => s.id === scenario.id) + 1) % BATTLES.length]; loadBattle(next.id); toast(`${scenario.name}. You command ${scenario.friendly}.`); };
  $('replay-play').onclick = () => { if (replayCursor >= snapshots.length - 1) setReplayTime(0); replayPlaying = !replayPlaying; updateUI(); };
  $('replay-scrub').oninput = event => { setReplayTime(snapshots[+event.target.value].time); replayPlaying = false; updateUI(); };
  function setSound(on, byUser) {
    soundOn = on;
    if (byUser) store('fc-sound', on ? 'on' : 'off');
    if (audio) { if (byUser && on) audio.unlock(); audio.setMuted(!on); }
    const button = $('sound-toggle');
    button.querySelector('.icon').innerHTML = icon(on ? 'sound' : 'mute');
    button.setAttribute('aria-pressed', String(on));
    button.title = audio && audio.available ? (on ? 'Sound on · M to mute' : 'Sound off · M to turn on') : 'This browser has no sound support';
    button.disabled = !(audio && audio.available);
  }
  $('sound-toggle').onclick = () => { setSound(!soundOn, true); toast(soundOn ? 'Sound on.' : 'Sound off.'); };
  setSound(soundOn, false);
  const wake = () => { if (audio && soundOn) audio.unlock(); };
  document.addEventListener('pointerdown', wake, true); document.addEventListener('keydown', wake, true);
  $('dismiss-hint').onclick = () => $('map-hint').hidden = true;
  $('briefing-toggle').onclick = () => setBriefing($('briefing-card').classList.contains('collapsed'));
  $('open-sidebar').onclick = () => $('settings').classList.add('open');
  $('close-sidebar').onclick = () => $('settings').classList.remove('open');
  document.querySelector('.brand').onclick = event => { event.preventDefault(); map.focus(); };
  ['guide-top', 'help-button'].forEach(id => $(id).onclick = () => openDialog('guide-dialog'));
  document.querySelectorAll('.dialog-close').forEach(button => button.onclick = () => button.closest('dialog').close());
  document.querySelectorAll('dialog').forEach(dialog => dialog.addEventListener('click', event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close(); } }));
  $('scenario-picker').onclick = () => {
    $('scenario-list').replaceChildren();
    BATTLES.forEach(s => {
      const card = document.createElement('div'); card.className = 'scenario-card' + (s.id === scenario.id ? ' active' : '');
      const take = command => () => { loadBattle(s.id, undefined, command); $('scenario-dialog').close(); $('settings').classList.remove('open'); toast(`${s.name}. You command ${scenario.friendly}.`); };
      const b = document.createElement('button'); b.className = 'scenario-option';
      b.innerHTML = `<span class="scenario-art"><span>${s.motif}</span></span><span class="scenario-copy"><small>${s.era}</small><h3>${s.name}</h3><p>${s.summary}</p><span>Command ${s.friendly} · ${s.commander} ↗</span></span>`;
      b.onclick = take(0);
      const other = document.createElement('button'); other.className = 'scenario-side';
      other.textContent = `Or command ${s.enemy} ↗`; other.onclick = take(1);
      card.append(b, other); $('scenario-list').append(card);
    }); openDialog('scenario-dialog');
  };
  $('history-button').onclick = () => {
    $('notes-title').textContent = scenario.name; $('notes-date').textContent = `${scenario.date} · ${scenario.location}`;
    $('notes-context').textContent = scenario.context; $('notes-tactic').textContent = scenario.tactic;
    $('notes-source').href = scenario.source; $('notes-source').textContent = `${scenario.sourceName} ↗`; openDialog('history-dialog');
  };
  // A button clicked with the mouse gives focus back, so Space keeps meaning "pause".
  document.addEventListener('click', event => {
    const button = event.target.closest && event.target.closest('button');
    if (button && event.detail > 0 && !button.closest('dialog')) button.blur();
  });
  document.addEventListener('keydown', event => {
    if (document.querySelector('dialog[open]') || /INPUT|SELECT|TEXTAREA/.test(event.target.tagName)) return;
    const digit = /^Digit[1-9]$/.test(event.code) ? +event.code.slice(5) : 0;
    if (digit && (event.ctrlKey || event.metaKey)) {
      // Ctrl+number saves the selection as a group; the number alone recalls it.
      event.preventDefault();
      if (selected.size && !replayMode) { groups.set(digit, [...selected]); toast(`Group ${digit} set.`); updateUI(); }
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Space' && event.target.tagName === 'BUTTON') return;
    const key = event.key.toLowerCase();
    if (event.code === 'Space') { event.preventDefault(); toggleRunning(); }
    else if (digit) { const ids = (groups.get(digit) || []).filter(id => isViable(engine.formations[id])); if (ids.length) selectIds(ids, event.shiftKey); }
    else if (key === 'a') { event.preventDefault(); all(); }
    else if (key === 'h') command('hold'); else if (key === 'c') command('charge');
    else if (key === 'm') { setSound(!soundOn, true); toast(soundOn ? 'Sound on.' : 'Sound off.'); }
    else if (key === 'escape') { selected.clear(); $('settings').classList.remove('open'); updateUI(); }
    else if (key === '?' || key === 'f1') { event.preventDefault(); openDialog('guide-dialog'); }
    else if (key.startsWith('arrow')) {
      event.preventDefault();
      panX += key === 'arrowleft' ? 70 : key === 'arrowright' ? -70 : 0; panY += key === 'arrowup' ? 70 : key === 'arrowdown' ? -70 : 0;
      glide(.3);
    }
    else if (key === '+' || key === '=') centerZoom(1.2); else if (key === '-') centerZoom(1 / 1.2);
  });
  // A background tab pauses, keeping commands and recorded time predictable.
  document.addEventListener('visibilitychange', () => { if (document.hidden) { running = false; replayPlaying = false; accumulator = 0; updateUI(); } });

  // Spend part of the pending keyboard pan and wheel zoom, so the view eases.
  function glide(share) {
    if (Math.abs(panX) + Math.abs(panY) > .5) {
      const dx = panX * share, dy = panY * share;
      renderer.pan(dx, dy); panX -= dx; panY -= dy;
    } else panX = panY = 0;
    if (Math.abs(Math.log(zoomPending)) > .003) {
      const step = Math.pow(zoomPending, share);
      renderer.zoomAt(zoomX, zoomY, step); zoomPending /= step;
    } else zoomPending = 1;
  }

  function frame(now) {
    const dt = lastFrame ? Math.min(.1, (now - lastFrame) / 1000) : 0; lastFrame = now;
    if (running && !engine.winner) {
      accumulator += dt * speed;
      while (accumulator >= 1 / 30) { engine.update(1 / 30); accumulator -= 1 / 30; recordSnapshot(); if (engine.winner) { pumpEvents(); finishBattle(); break; } }
      pumpEvents();
    }
    if (replayMode && replayPlaying) { setReplayTime(replayTime + dt * speed); if (replayCursor >= snapshots.length - 1) replayPlaying = false; }
    glide(Math.min(1, dt * 13));
    coachTick();
    const formations = currentFormations();
    const stats = replayMode ? snapshots[Math.min(Math.floor(replayCursor), snapshots.length - 1)] : engine.getStats();
    const goal = stats.objective ? {...stats.objective, label: `${stats.objective.name.toUpperCase()} · ${(stats.objective.holder === 0 ? scenario.friendly : scenario.enemy).toUpperCase()} HOLD`} : null;
    renderer.render(formations, replayMode ? new Set() : selected, {time: replayMode ? replayTime : engine.time, effects: currentEffects(), selectionRect,
      paused: !running && !(replayMode && replayPlaying), hoverId: replayMode ? null : hoverId, facingPreview, deployment: !replayMode && engine.deploying ? engine.deployment : null, deployPreview, marks: coachMarks(), fog: stats.fog || 0, rangeFactor: 1 - (stats.fog || 0) * .45, objective: goal});
    if (audio && audio.ready) {
      const scale = renderer.scale || 1;
      audio.update({time: replayMode ? replayTime : engine.time, effects: currentEffects(), formations, speed,
        active: running || (replayMode && replayPlaying),
        view: {cx: renderer.view.cx, cy: renderer.view.cy, halfW: renderer.width / 2 / scale, halfH: renderer.height / 2 / scale}});
    }
    if (renderer.drawMinimap && frameIndex++ % 3 === 0 && mini.offsetParent !== null) renderer.drawMinimap(mini, formations, replayMode ? null : selected);
    uiElapsed += dt; fpsElapsed += dt; frameCount++;
    if (uiElapsed > .12) { updateUI(); uiElapsed = 0; }
    if (fpsElapsed >= 1) { $('fps').textContent = `${Math.round(frameCount / fpsElapsed)} FPS`; $('renderer-label').textContent = renderer.stats.renderer === 'WebGL' ? 'GPU' : 'CANVAS'; frameCount = 0; fpsElapsed = 0; }
    requestAnimationFrame(frame);
  }
  loadBattle('cannae');
  if (!stored('fc-guide', '')) offerCoach();
  requestAnimationFrame(frame);
})();
