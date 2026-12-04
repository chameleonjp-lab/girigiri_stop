import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

const hold=300; // ms the frame of the lens on the road stays (run.ts contactHold)

// Exercise the normal game loop with different phases between refresh and impact.
export async function checkContinuousViews(page,captureDir) {
  for(const [w,h,hz,phase] of [[402,700,60,.25],[700,402,30,.8],[874,402,120,0]]) {
    await page.setViewportSize({width:w,height:h});
    if(captureDir && hz===60) await mkdir(captureDir,{recursive:true});
    const times=await page.evaluate(()=>{
      const start=performance.now();
      document.querySelector(document.querySelector('#home').hidden?'#again':'#start').click();
      return {release:start+1800,impact:start+1800+1000*Math.sqrt(2*model.height/9.80665)};
    });
    const dt=1000/hz, crossing=times.impact+dt*phase;
    let poses=0, steps=0, contactFrames=0;
    for(let n=-Math.ceil(310/dt); n<=Math.ceil(1400/dt); n++) {
      const now=crossing+n*dt;
      const row=await page.evaluate(({now})=>{
        window.step(now);
        const view=document.body.dataset.view;
        const wrist=model.arms.getObjectByName('wrist')?.getWorldPosition(new THREE.Vector3()).z;
        return {view,black:Number(document.querySelector('#black').style.opacity),wrist,
          lens:model.first.position.y-model.zero.y,result:!document.querySelector('#result').hidden};
      },{now});
      const since=now-times.impact;
      if(since<0) {
        assert.equal(row.view,'fall');
        // Each frame is the lens at the game distance of that instant, nothing else.
        const t=(now-times.release)/1000;
        const expected=await page.evaluate(t=>model.height-9.80665*t*t/2+.00045,t);
        assert.ok(Math.abs(row.lens-expected)<1e-9,'lens height '+JSON.stringify({row,expected}));
      } else if(since<hold) {
        assert.equal(row.view,'contact');assert.equal(row.black,0);
        assert.ok(Math.abs(row.lens-.00045)<1e-12,'contact frame is not on the road');
        contactFrames++;
      } else {
        const t=since-hold;
        assert.equal(row.view,'wake');
        if(t<140) assert.equal(row.black,1);
        if(t>260 && t<260+340/3) {
          const u=(t-260)/(340/3);
          const ease=u*u*u*(u*(6*u-15)+10);
          assert.ok(Math.abs(row.wrist-(-.057-.393*ease))<.0001);
          poses++;
        }
        assert.equal(row.result,t>=940);
      }
      if(captureDir && hz===60) await page.screenshot({path:captureDir+'/'+String(steps).padStart(4,'0')+'.jpg',type:'jpeg'});
      steps++;
    }
    assert.ok(contactFrames>=Math.floor(hold/dt)-1,'contact frame not held');
    assert.ok(poses>=3);
    console.log(w+'×'+h,hz+' Hz, release to impact:',(times.impact-times.release).toFixed(3),'ms;',
      contactFrames,'contact frames,',poses,'intermediate arm poses');
  }
}
