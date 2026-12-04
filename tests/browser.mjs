import assert from 'node:assert/strict';
// Written out again here so the page's formatter is checked independently.
const shownText=mm=>mm>=1000?(Math.floor(mm/10)/100).toFixed(2)+'m':mm>=100?Math.floor(mm/10)+'cm':mm+'mm';
const recordOf=text=>text.replace(/\s/g,'');
import { checkContinuousViews } from './continuous-views.mjs';
import { checkGroundViews } from './ground-views.mjs';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium, webkit } from 'playwright';

const captures=process.env.CAPTURE_DIR;
if(captures) await mkdir(captures,{recursive:true});
const fixture = await createServer({
  server:{hmr:false,watch:null,host:'127.0.0.1',port:0},logLevel:'error',
  plugins:[{name:'browser-test-entry',transformIndexHtml:{order:'pre',handler:html=>html.replace('./src/main.ts','./tests/browser-probe.js')}}]
});
await fixture.listen();
let browser;
try {
  const engine=process.env.ENGINE==='webkit'?webkit:chromium;
  browser=await engine.launch({executablePath:process.env.BROWSER_EXECUTABLE,
    ...(engine===chromium?{args:['--enable-unsafe-swiftshader','--use-angle=swiftshader']}: {})});
  const page=await browser.newPage({viewport:{width:402,height:700},deviceScaleFactor:1,hasTouch:true});
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const url='http://127.0.0.1:'+fixture.httpServer.address().port+'/';
  const requests=[];page.on('request',r=>requests.push(r.url()));
  const shot=async name=>{if(captures) await page.screenshot({path:captures+'/'+name+'.png'});};
  const state=()=>page.locator('body').getAttribute('data-view');
  const has=selector=>page.locator(selector).isVisible();
  const step=t=>page.evaluate(time=>window.step(time),t);
  const button=id=>page.evaluate(id=>document.getElementById(id).click(),id);
  const press=time=>page.evaluate(t=>{window.press(t);window.press(t,'pointerup');},time);
  const info=async()=>page.evaluate(()=>({H:model.height,now:performance.now(),gap:model.forehead.y,
    initialMeshes:model.gl.info.memory.geometries, textures:model.gl.info.memory.textures}));
  await page.goto(url);await page.waitForFunction(()=>document.body.dataset.view==='home',{},{polling:100,timeout:120000});
  assert.equal(await page.title(),'ギリギリストップ');
  assert.equal(await page.locator('#home h1').innerText(),'ギリギリストップ');
  const initial=await info();console.log('Course',initial);await shot('roof');
  // First visit, blocked required asset and successful reload.
  await page.route('**/models/arms.glb',route=>route.abort());
  await page.reload();await page.waitForFunction(()=>document.querySelector('#start').textContent==='再読み込み',{},{polling:100});
  await page.unroute('**/models/arms.glb');await button('start');
  await page.waitForFunction(()=>document.body.dataset.view==='home',{},{polling:100,timeout:120000});
  const road=await page.evaluate(()=>{
    // The white line's centre alone cannot detect a missing half of the near road tile.
    const caster=new THREE.Raycaster(), down=new THREE.Vector3(0,-1,0);
    const bad=[];
    for(const x of [-.69,-.24,-.17,-.03,.03,.17,.24,.69])
      for(const z of [-.69,-.24,-.17,-.03,.03,.17,.24,.69]) {
        caster.set(new THREE.Vector3(x,.5,z),down);
        const hit=caster.intersectObject(model.outside.children[0],true)[0];
        if(!hit || Math.abs(hit.point.y)>1e-6) bad.push([x,z]);
      }
    return bad;
  });
  assert.deepEqual(road,[],'Holes or shifted vertices in the road around the white line');
  assert.equal(await page.locator('#cross').count(),0);
  const stats=await info();
  const target=(release,mm)=>release+1000*Math.sqrt(2*(stats.H-mm/1000)/9.80665);
  let primedCount=requests.filter(x=>x.includes('/models/')).length;
  for(const [i,mm] of [29000,37,500,500.01,.01,0,3470,37,0,500,108,920,1,300].entries()) {
    const w=i<10 && i%3===1?700:402, h=w===700?402:i<10 && i%3===2?874:700;
    await page.setViewportSize({width:w,height:h});
    const begin=await page.evaluate(()=>performance.now());
    await button(i===0?'start':'again');
    await step(begin+500);assert.equal(await state(),'intro');
    // A held press during the introduction and a second finger cannot score.
    await page.evaluate(t=>window.press(t),begin+500);
    const release=begin+1800;
    await step(release+1);assert.equal(await state(),'fall');
    await page.evaluate(t=>{window.press(t,'pointerdown',{isPrimary:false,pointerId:22});window.press(t,'pointerup',{isPrimary:false,pointerId:22});window.press(t,'pointerup');},release+1);
    if(i===0) {
      await shot('fall');
    }
    const impact=target(release,0), t=target(release,mm);
    if(mm===0) {
      await step(impact+.000001);
      assert.equal(await page.evaluate(()=>model.arms.visible),false);
      if(i===5) await shot('contact');
      // A tap once the contact frame is on screen (one refresh after it was drawn).
      await press(impact+40);
      await step(impact+150);assert.equal(await state(),'contact');
      if(i===5) await shot('contact-hold');
      await step(impact+481);await step(impact+821);assert.equal(await state(),'wake');
      assert.equal(await has('#again'),false);
      await step(impact+2100);assert.equal(await has('#again'),true);
      if(i===5) await shot('bedroom');
      continue;
    }
    // Pre-contact inputs may arrive after darkness or even after the bedroom result.
    const delivery=i===1 ? impact+350 : i===12 ? impact+960 : t+1;
    // The tap stops the frame on screen: draw one exactly at the target instant.
    // It is on screen from the next refresh, 16 ms later, when the tap lands.
    await step(t);await step(t+16);if(delivery>t+16) await step(delivery);
    await press(t+20);
    await step(delivery+16);assert.equal(await state(),'freeze');
    await press(t+1);await step(delivery+32);
    if(mm<=500){
      assert.equal(await state(),'replay');assert.equal(await has('#record'),false);
      if(i===1) {await step(delivery+3200);await shot('replay');}
      await step(delivery+4700);
    }
    assert.equal(await state(),'measure');assert.equal(await has('#guides'),true);
    const value=await page.locator('#record').innerText();assert.equal(recordOf(value),shownText(Math.ceil(mm)));
    const visible=await page.evaluate(()=>{
      const h=document.querySelector('#result').getBoundingClientRect().top;
      return ['zero','scale'].map(id=>{const b=document.getElementById(id).getBoundingClientRect();
        return {id,inside:b.x>=0 && b.right<=innerWidth && b.y>=0 && b.bottom<=h,box:b.toJSON(),innerWidth,h};});
    });assert.ok(visible.every(o=>o.inside),'scale outside the viewport at '+mm+' '+JSON.stringify(visible));
    const ruler=await page.evaluate(()=>{
      const box=document.querySelector('#result').getBoundingClientRect();
      const p=model.figure.localToWorld(model.forehead.clone()).project(model.side);
      const ground=model.zero.clone().project(model.side);
      const head=document.querySelector('#upper').getBoundingClientRect(),base=document.querySelector('#lower').getBoundingClientRect();
      return [head.x-(1+p.x)*innerWidth/2,head.y-(1-p.y)*box.top/2,base.y-(1-ground.y)*box.top/2];
    });
    assert.ok(ruler.every(n=>Math.abs(n)<1),'guide moved after panel layout '+JSON.stringify(ruler));
    if(i>=10) await shot('measure-'+mm);
    if(i===0) await shot('far');
    if(i===1) await shot('near-landscape');
    if(i===7) {await page.setViewportSize({width:402,height:700});await page.evaluate(()=>window.dispatchEvent(new Event('resize')));await step(delivery+4800);await shot('near');}
  }
  assert.equal(await page.evaluate(()=>localStorage.getItem('ato-nanmiri.best.mm.v1')),'1');
  // Before 30 m a tap is refused and not used up; the hint says when stopping opens.
  {
    await page.setViewportSize({width:402,height:700});
    const begin=await page.evaluate(()=>performance.now());
    await button('again');
    const release=begin+1800, far=target(release,40000), near=target(release,20000);
    await step(release+1);await step(far);await step(far+16);
    assert.match(await page.locator('#hint').innerText(),/30 mを切ったら/);
    await press(far+20);await step(far+32);assert.equal(await state(),'fall','a tap at 40 m stopped the fall');
    await step(near);await step(near+16);
    assert.match(await page.locator('#hint').innerText(),/タップで止める/);
    await press(near+20);await step(near+32);assert.equal(await state(),'freeze');
    await step(near+600);assert.equal(await state(),'measure');
    assert.equal(recordOf(await page.locator('#record').innerText()),'20.00m');
  }
  // A tap is judged on the picture shown, like pausing a video at 60 Hz.
  for(const afterContactFrame of [false,true]) {
    await page.setViewportSize({width:402,height:700});
    const begin=await page.evaluate(()=>performance.now());
    await button('again');
    const release=begin+1800, impact=target(release,0);
    let frame=release+1;
    while(frame<impact) {await step(frame);frame+=1000/60;}
    const last=frame-1000/60; // the last frame drawn before contact; frame is the contact frame
    if(afterContactFrame) {
      await step(frame);assert.equal(await state(),'contact');
      // The contact frame is on screen from the next refresh.
      await press(frame+20);await step(frame+21);assert.equal(await state(),'contact');
      await step(frame+2500);assert.equal(await has('#again'),true);
      assert.match(await page.locator('#record').innerText(),/失敗/);
    } else {
      // Physically past the ground, before the contact frame is drawn. The frame
      // drawn last has not reached the screen; the one before it is shown.
      await press((impact+frame)/2);await step(frame);
      assert.equal(await state(),'freeze');
      const shownMm=await page.evaluate(([r,l])=>Math.ceil(1000*(model.height-9.80665*((l-r)/1000)**2/2)),[release,last-1000/60]);
      await step(frame+4800);assert.equal(await state(),'measure');
      const value=await page.locator('#record').innerText();
      assert.equal(recordOf(value),shownText(shownMm));
      console.log('Tap after the physical contact, before the contact frame: recorded',shownMm,'mm');
    }
  }
  assert.equal(requests.filter(x=>x.includes('/models/')).length,primedCount);
  // The actual submitted geometry, including skin and morphs, is checked in each view.
  const rows=[];
  for(const [w,h] of [[402,700],[700,402]]) {
    await page.setViewportSize({width:w,height:h});
    for(const mm of [0,37,500]) for(const side of [false,true]) {
      const row=await page.evaluate(({w,h,mm,side})=>{
        const m=model,d=mm/1000;m.resize();m.fall(d,false);
        const low=m.lowest(m.figure);
        if(side) m.measure(d,{x:0,y:0,w,h});else m.fall(d,true);
        const verts=new THREE.Raycaster(new THREE.Vector3(0,1,0),new THREE.Vector3(0,-1,0))
          .intersectObject(m.outside.children[0],true);
        // Force a second render without the arm subtree. It must be pixel-identical.
        function pixels(){
          const target=new THREE.WebGLRenderTarget(w,h);
          const gl=m.gl;gl.setRenderTarget(target);gl.setViewport(0,0,w,h);gl.setScissorTest(false);gl.render(m.outside,side?m.side:m.first);
          const rgba=new Uint8Array(w*h*4);gl.readRenderTargetPixels(target,0,0,w,h,rgba);gl.setRenderTarget(null);target.dispose();return rgba;
        }
        const a=pixels();m.arms.removeFromParent();const b=pixels();m.figure.add(m.arms);
        let diff=0;for(let i=0;i<a.length;i+=4) if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]) diff++;
        return {mm,side,w,h,armPixels:diff,skin:low.names.includes('V04_Head_hm08_skin_and_ears'),
          gap:1000*(low.position.y-verts[0].point.y)};
      },{w,h,mm,side});
      assert.equal(row.skin,true);assert.ok(Math.abs(row.gap-mm)<.001);
      assert.equal(row.armPixels,0);rows.push(row);
      if(captures) {
        await page.evaluate(({w,h,mm,side})=>{
          if(side) model.measure(mm/1000,{x:0,y:0,w,h});else model.fall(mm/1000,true);
        },{w,h,mm,side});
        await page.screenshot({path:captures+'/check-'+w+'-'+mm+'-'+(side?'side':'first')+'.png',
          style:'main > :not(canvas){visibility:hidden!important}'});
      }
    }
  }
  await checkGroundViews(page);
  assert.equal(rows.length,12);console.log('12 views, 0 arm pixels. Max gap error (mm)',Math.max(...rows.map(r=>Math.abs(r.gap-r.mm))));
  await page.reload();await page.waitForFunction(()=>document.body.dataset.view==='home',{},{polling:100,timeout:120000});
  assert.match(await page.locator('#home .best').innerText(),/1 mm/);
  // Pause while falling, wait in the background, explicitly resume with a fresh input.
  await button('start');await step(3020);await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
  assert.equal(await has('#paused'),true);await step(23020);await button('resume');await press(22000);
  await step(23030);assert.equal(await state(),'fall');
  // A tap right after resuming is still above 30 m and is refused; one below 30 m stops.
  await press(23030);await step(23046);assert.equal(await state(),'fall');
  await step(26000);await step(26016);await press(26020);await step(26030);assert.equal(await state(),'freeze');
  // A browser that denies storage still shows the result and accepts another round.
  await page.evaluate(()=>{Storage.prototype.setItem=()=>{throw Error('storage unavailable');};localStorage.clear();});
  await step(26062);assert.equal(await state(),'measure');assert.equal(await has('#again'),true);
  assert.match(await page.locator('#result .best').innerText(),/保存できません/);
  await button('again');await step(26100);assert.equal(await state(),'intro');
  // The Space key stops the fall on the PC page only, judged on the frame on screen like a tap.
  async function keyRound(p,expectStop) {
    await p.reload();
    await p.waitForFunction(()=>document.body.dataset.view==='home',{},{polling:100,timeout:120000});
    const pstep=t=>p.evaluate(time=>window.step(time),t);
    const pstate=()=>p.locator('body').getAttribute('data-view');
    const begin=await p.evaluate(()=>performance.now());
    await p.evaluate(()=>document.getElementById('start').click());
    const H=await p.evaluate(()=>model.height);
    const release=begin+1800, t=release+1000*Math.sqrt(2*(H-.037)/9.80665);
    await pstep(release+1);await pstep(t);
    if(!expectStop) {
      assert.equal(await p.evaluate(t=>window.key(t),t),false,'Space was taken on the phone page');
      await pstep(t+1);assert.equal(await pstate(),'fall');
      return;
    }
    assert.equal(await p.evaluate(t=>window.key(t,'keydown',{repeat:true}),t),true);
    // 16 ms after the 37 mm frame the lens has already reached the road.
    await pstep(t+16);assert.equal(await pstate(),'contact','a held key stopped the fall');
    // Pressed while the 37 mm frame was on screen (the next frame not yet shown).
    await p.evaluate(t=>window.key(t),t+20);await pstep(t+22);assert.equal(await pstate(),'freeze');
    await pstep(t+4800);
    const value=await p.locator('#record').innerText();assert.equal(recordOf(value),'37mm');
  }
  const phone=await page.evaluate(()=>({device:document.body.dataset.device,how:document.querySelector('#how').textContent}));
  console.log('Touch page',JSON.stringify(phone));
  assert.equal(phone.device,'mobile');assert.match(phone.how,/タップ/);
  await keyRound(page,false);
  // A desktop browser without touch is served the PC page. Both pages use one storage key for the best.
  {
    const pc=await browser.newPage({viewport:{width:1280,height:800},deviceScaleFactor:1});
    await pc.goto(url);await pc.waitForFunction(()=>document.body.dataset.view==='home',{},{polling:100,timeout:120000});
    const info=await pc.evaluate(()=>{const b=document.querySelector('#home').getBoundingClientRect();
      return {device:document.body.dataset.device,how:document.querySelector('#how').textContent,
        ratio:model.gl.getPixelRatio(),homeCenter:(b.top+b.bottom)/2/innerHeight};});
    console.log('Desktop page',JSON.stringify(info));
    assert.equal(info.device,'pc');assert.match(info.how,/クリック/);
    assert.ok(Math.abs(info.homeCenter-.5)<.02,'PC title is not half way down');
    await keyRound(pc,true);
    // While paused, Space is left to the resume button.
    await pc.evaluate(()=>{document.getElementById('again').click();window.step(performance.now()+1900);
      window.dispatchEvent(new Event('pagehide'));});
    assert.equal(await pc.evaluate(()=>!document.getElementById('paused').hidden),true);
    assert.equal(await pc.evaluate(()=>window.key(performance.now())),false,'Space was taken while paused');
    if(captures) await pc.screenshot({path:captures+'/pc-measure.png'});
    await pc.close();
  }
  // Check mode: a 10 m fall, every frame labelled, one picture on the last frame before contact.
  {
    const chk=await browser.newPage({viewport:{width:402,height:700},deviceScaleFactor:1,hasTouch:true});
    await chk.goto(url+'?check');
    await chk.waitForFunction(()=>document.body.dataset.view==='home',{},{polling:100,timeout:120000});
    const rows=await chk.evaluate(()=>{
      const begin=performance.now();document.getElementById('start').click();
      const impact=begin+1000*Math.sqrt(2*10/9.80665), dt=1000/60, out=[];
      for(let t=begin+1;t<impact+dt*3;t+=dt) {
        window.step(t);
        out.push({t,view:document.body.dataset.view,marker:!document.getElementById('marker').hidden,
          label:document.getElementById('probe').textContent});
      }
      return {impact,dt,out};
    });
    const falls=rows.out.filter(r=>r.view==='fall');
    const marked=falls.filter(r=>r.marker);
    assert.equal(marked.length,1,'one marked frame '+JSON.stringify(marked));
    assert.equal(marked[0],falls.at(-1),'the marker is on the last frame before contact');
    assert.match(falls[0].label,/#1　\d+\.\d mm/);
    const after=rows.out.find(r=>r.view==='contact');
    assert.equal(after.marker,false);assert.match(after.label,/激突　最後に描いたコマ：.*1秒に約60回/);
    console.log('Check mode:',falls.length,'fall frames from 10 m; last',marked[0].label,'|',after.label);
    if(captures) {
      // Show the marked frame again for a picture of what the recording shows.
      await chk.reload();await chk.waitForFunction(()=>document.body.dataset.view==='home',{},{polling:100,timeout:120000});
      await chk.evaluate(t=>{const b=performance.now();document.getElementById('start').click();
        for(let x=b+1;x<=b+t;x+=1000/60) window.step(x);},marked[0].t-rows.out[0].t+1);
      await chk.screenshot({path:captures+'/check-last-frame.png'});
    }
    await chk.close();
  }
  await page.reload();
  await page.waitForFunction(()=>document.body.dataset.view==='home',{},{polling:100,timeout:120000});
  await checkContinuousViews(page,process.env.CONTINUITY_CAPTURE_DIR);
  assert.deepEqual(errors,[]);console.log('14 rounds, storage reload, required asset retry and manual resume passed.');
} finally { await browser?.close();await fixture.close(); }
