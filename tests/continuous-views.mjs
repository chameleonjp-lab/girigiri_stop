import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

// Exercise the normal game loop with different phases between refresh and impact.
export async function checkContinuousViews(page,captureDir) {
  for(const [w,h,hz] of [[402,700,60],[700,402,30],[874,402,120]]) {
    await page.setViewportSize({width:w,height:h});
    if(captureDir && hz===60) await mkdir(captureDir,{recursive:true});
    const times=await page.evaluate(()=>{
      const start=performance.now();
      document.querySelector(document.querySelector('#home').hidden?'#again':'#start').click();
      return {release:start+1800,impact:start+1800+1000*Math.sqrt(2*model.height/9.80665)};
    });
    const dt=1000/hz;
    // First normal frame after contact falls a quarter-exposure past impact.
    const exposure=Math.min(dt/2,1000/120), crossing=times.impact+exposure/4;
    let poses=0, steps=0;
    for(let n=-Math.ceil(310/dt); n<=Math.ceil(1000/dt); n++) {
      const now=crossing+n*dt;
      const row=await page.evaluate(({now})=>{
        window.step(now);
        const view=document.body.dataset.view;
        const wrist=model.arms.getObjectByName('wrist').getWorldPosition(new THREE.Vector3()).z;
        return {view,black:Number(document.querySelector('#black').style.opacity),wrist,
          result:!document.querySelector('#result').hidden};
      },{now});
      if(n<0) assert.equal(row.view,'fall');
      else {
        assert.equal(row.view,'wake');
        const since=now-times.impact;
        if(n===0) assert.ok(Math.abs(row.black-.25)<.001,'Contact shutter coverage '+row.black);
        if(n>0 && since<140) assert.equal(row.black,1);
        if(since>260 && since<260+340/3) {
          const t=(since-260)/(340/3);
          const ease=t*t*t*(t*(6*t-15)+10);
          assert.ok(Math.abs(row.wrist-(-.057-.393*ease))<.0001);
          poses++;
        }
        assert.equal(row.result,since>=940);
      }
      if(captureDir && hz===60) await page.screenshot({path:captureDir+'/'+String(steps).padStart(4,'0')+'.jpg',type:'jpeg'});
      steps++;
    }
    assert.ok(poses>=3);
    console.log(w+'×'+h,hz+' Hz, release to impact:',(times.impact-times.release).toFixed(3),'ms;',poses,'intermediate arm poses');
  }
}
