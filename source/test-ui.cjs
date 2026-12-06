/* Optional browser integration checks: npm install playwright, then install Chromium.
   Run: node test-ui.cjs; set BROWSER_EXECUTABLE to use an existing Chromium binary. */
const {chromium} = require('playwright');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const assert = require('node:assert/strict');

(async () => {
  const browser = await chromium.launch({headless:true,
    executablePath:process.env.BROWSER_EXECUTABLE || undefined,
    args:['--no-sandbox','--enable-webgl','--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
  const page=await browser.newPage({viewport:{width:1440,height:1000},deviceScaleFactor:1});
  const errors=[]; page.on('pageerror',e=>errors.push(e.message));
  await page.goto(pathToFileURL(path.join(__dirname,'index.html')).href);
  await page.waitForFunction(()=>window.fieldCommand && fieldCommand.renderer.stats.drawnSoldiers===10000);
  assert.equal(await page.evaluate(()=>fieldCommand.engine.formations.reduce((n,f)=>n+f.count,0)),10000);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.screenshot({path:path.join(__dirname,'preview-desktop.png')});
  await page.selectOption('#army-size','100000');
  await page.waitForFunction(()=>fieldCommand.renderer.stats.drawnSoldiers===100000);
  const renderer=await page.evaluate(()=>({name:fieldCommand.renderer.stats.renderer,error:fieldCommand.renderer.gl?.getError(),points:fieldCommand.renderer.stats.drawnSoldiers}));
  assert.equal(renderer.points,100000); if(renderer.name==='WebGL')assert.equal(renderer.error,0);
  await page.locator('.unit-card').first().click();
  assert.deepEqual(await page.evaluate(()=>fieldCommand.selected),[0]);
  const destination=await page.evaluate(()=>{const p=fieldCommand.renderer.worldToScreen(300,610),r=document.getElementById('map-container').getBoundingClientRect();return {x:r.left+p.x,y:r.top+p.y};});
  await page.mouse.click(destination.x,destination.y);
  assert.equal(await page.evaluate(()=>fieldCommand.engine.formations[0].command),'move');
  const flank=await page.evaluate(()=>{const p=fieldCommand.renderer.worldToScreen(330,560),r=document.getElementById('map-container').getBoundingClientRect();return {x:r.left+p.x,y:r.top+p.y};});
  await page.mouse.click(flank.x,flank.y,{button:'right'});
  assert.equal(await page.evaluate(()=>Math.round(fieldCommand.engine.formations[0].targetX)),330);
  await page.mouse.move(flank.x+90,flank.y,{steps:2});await page.mouse.down({button:'right'});await page.mouse.move(flank.x+150,flank.y,{steps:3});await page.mouse.up({button:'right'});
  assert.ok(Math.abs(await page.evaluate(()=>fieldCommand.engine.formations[0]._faceAngle))<.1);
  const foe=await page.evaluate(()=>{const f=fieldCommand.engine.formations[14],p=fieldCommand.renderer.worldToScreen(f.x,f.y),r=document.getElementById('map-container').getBoundingClientRect();return {x:r.left+p.x,y:r.top+p.y};});
  await page.mouse.move(foe.x,foe.y);await page.waitForFunction(()=>fieldCommand.hoverId>=12&&!document.getElementById('hover-tip').hidden);
  await page.mouse.click(destination.x,destination.y,{button:'right'});
  await page.click('#play-button'); await page.waitForTimeout(1300);
  assert.ok(await page.evaluate(()=>fieldCommand.engine.time)>0.7);
  const sound=await page.evaluate(()=>({ready:fieldCommand.audio.ready,state:fieldCommand.audio.ctx.state,played:fieldCommand.audio.played,on:fieldCommand.soundOn}));
  assert.equal(sound.ready,true);assert.equal(sound.on,true);assert.ok(sound.played>0,'the opening call sounds');
  await page.keyboard.press('m');assert.equal(await page.evaluate(()=>fieldCommand.soundOn),false);assert.equal(await page.evaluate(()=>fieldCommand.audio.muted),true);
  await page.click('#sound-toggle');assert.equal(await page.evaluate(()=>fieldCommand.soundOn),true);
  // Render real audio offline: every call and effect must be audible, finite and unclipped.
  const rendered=await page.evaluate(async()=>{const view={cx:900,cy:600,halfW:900,halfH:600},out=[];
    const render=async(label,style,play)=>{const ctx=new OfflineAudioContext(2,44100*3,44100),a=new BattleAudio({context:ctx});a.setStyle(style);play(a);
      const data=(await ctx.startRendering()).getChannelData(0);let peak=0,bad=0;for(const v of data){if(!Number.isFinite(v))bad++;peak=Math.max(peak,Math.abs(v));}out.push({label,peak,bad});};
    for(const name of Object.keys(BattleAudio.CALLS))for(const style of ['horn','bugle'])await render(style+' '+name,style,a=>a.cue(name,.05));
    for(const type of ['arrow','musket','cannon','impact'])await render(type,'horn',a=>a.effect({type,x:900,y:600,w:120},view,1,.05));
    await render('melee and hooves','horn',a=>a.update({time:5,active:true,effects:[],view,formations:[{id:0,count:900,x:900,y:600,engaged:1,status:'attacking',type:'infantry'},{id:1,count:400,x:800,y:600,status:'moving',type:'cavalry'}]}));
    return out;});
  for(const r of rendered){assert.equal(r.bad,0,r.label);assert.ok(r.peak>.02&&r.peak<1,`${r.label} peak ${r.peak}`);}
  assert.ok(await page.evaluate(()=>fieldCommand.engine.formations[0].y)<790);
  await page.click('#play-button');
  const pausedTime=await page.evaluate(()=>fieldCommand.engine.time);
  await page.waitForTimeout(200); assert.equal(await page.evaluate(()=>fieldCommand.engine.time),pausedTime);
  await page.click('#hold-order');assert.equal(await page.evaluate(()=>fieldCommand.engine.formations[0].command),'hold');
  await page.selectOption('#formation-select','column');assert.equal(await page.evaluate(()=>fieldCommand.engine.formations[0].stance),'column');
  await page.click('#select-all');assert.equal(await page.evaluate(()=>fieldCommand.selected.length),12);
  await page.click('#replay-button');assert.equal(await page.evaluate(()=>fieldCommand.replayMode),true);
  await page.locator('#replay-scrub').evaluate(el=>{el.value=el.max;el.dispatchEvent(new Event('input',{bubbles:true}));});
  await page.click('#play-button');await page.waitForTimeout(200);
  assert.ok(await page.evaluate(()=>fieldCommand.replayCursor)<await page.evaluate(()=>fieldCommand.recordingLength-1));
  await page.click('#exit-replay');assert.equal(await page.evaluate(()=>fieldCommand.replayMode),false);
  assert.equal(await page.evaluate(()=>fieldCommand.engine.time),pausedTime);
  const zoom=await page.evaluate(()=>fieldCommand.renderer.view.zoom);await page.click('#zoom-in');
  assert.ok(await page.evaluate(()=>fieldCommand.renderer.view.zoom)>zoom);await page.click('#reset-view');
  await page.click('#scenario-picker');await page.locator('.scenario-option').nth(1).click();
  assert.equal(await page.evaluate(()=>fieldCommand.engine.scenarioId),'hastings');
  assert.equal(await page.evaluate(()=>fieldCommand.recordingLength),1);
  await page.click('#scenario-picker');await page.locator('.scenario-option').nth(2).click();
  assert.equal(await page.evaluate(()=>fieldCommand.engine.scenarioId),'austerlitz');
  await page.locator('.unit-card').nth(1).click();
  await page.selectOption('#formation-select','square');
  assert.equal(await page.evaluate(()=>fieldCommand.engine.formations[1].stance),'square');
  assert.ok(await page.locator('#condition-ammo').textContent());
  await page.click('#history-button');assert.ok(await page.locator('#notes-context').textContent());await page.locator('#history-dialog .dialog-close').click();
  await page.click('#scenario-picker');await page.locator('.scenario-option').first().click();
  await page.selectOption('#army-size','10000');
  await page.setViewportSize({width:390,height:844});await page.waitForTimeout(250);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  const flag=await page.evaluate(()=>{const f=fieldCommand.engine.formations[2],ren=fieldCommand.renderer,p=ren.worldToScreen(f.x,f.y),r=document.getElementById('map-container').getBoundingClientRect(),a=f.angle+Math.PI/2;return {x:r.left+p.x,y:r.top+p.y-Math.max(14,(Math.abs(Math.sin(a))*f.width+Math.abs(Math.cos(a))*f.depth)*ren.scale/2+7)};});
  await page.mouse.click(flag.x,flag.y);assert.deepEqual(await page.evaluate(()=>fieldCommand.selected),[2]);
  await page.screenshot({path:path.join(__dirname,'preview-mobile.png')});
  await page.click('#open-sidebar');await page.click('#scenario-picker');await page.locator('.scenario-option').nth(1).click();
  assert.equal(await page.evaluate(()=>fieldCommand.engine.scenarioId),'hastings');
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({passed:true,renderer,checks:'load, 100k draw count, selection, movement, right-click orders, facing drag, hover tip, sound start/mute and offline audio render, pause, hold, formations, select all, replay end restart/scrub/return, zoom, scenarios, notes, mobile flag selection, overflow, runtime errors'},null,2));
  await browser.close();
})().catch(error=>{console.error(error);process.exit(1);});
