import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

// Exercise the normal game loop with different phases between refresh and impact.
export async function checkContinuousViews(page,captureDir) {
  for(const [w,h,hz,afterContact] of [[402,700,60,.25],[700,402,30,.8],[874,402,120,0]]) {
    await page.setViewportSize({width:w,height:h});
    if(captureDir && hz===60) await mkdir(captureDir,{recursive:true});
    const times=await page.evaluate(()=>{
      const start=performance.now();
      document.querySelector(document.querySelector('#home').hidden?'#again':'#start').click();
      return {release:start+1800,impact:start+1800+1000*Math.sqrt(2*model.height/9.80665)};
    });
    const dt=1000/hz;
    // Include exact contact and two different positions within the shutter.
    const exposure=Math.min(dt/2,1000/120), crossing=times.impact+exposure*afterContact;
    let poses=0, steps=0;
    for(let n=-Math.ceil(310/dt); n<=Math.ceil(1000/dt); n++) {
      const now=crossing+n*dt;
      const row=await page.evaluate(({now})=>{
        window.step(now);
        const view=document.body.dataset.view;
        const wrist=model.arms.getObjectByName('wrist')?.getWorldPosition(new THREE.Vector3()).z;
        return {view,black:Number(document.querySelector('#black').style.opacity),wrist,
          result:!document.querySelector('#result').hidden};
      },{now});
      if(n<0) assert.equal(row.view,'fall');
      else {
        assert.equal(row.view,'wake');
        const since=now-times.impact;
        if(n===0) assert.ok(Math.abs(row.black-afterContact)<.001,'Contact shutter coverage '+row.black);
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
    const paint=await page.evaluate(()=>{
      const m=window.model, exposure=1/120;
      const end=Math.sqrt(2*m.height/9.80665);
      const sample=()=>{
        const canvas=document.createElement('canvas');
        canvas.width=96;canvas.height=150;
        return canvas.getContext('2d',{willReadFrequently:true});
      };
      const actual=sample(),reference=sample(),still=sample();
      const draw=ctx=>ctx.drawImage(m.gl.domElement,0,0,96,150);
      const pixels=ctx=>ctx.getImageData(0,0,96,150).data;
      m.fallFrame(m.height,end,exposure);draw(actual);
      // The independently composited reference uses the ordinary sharp renderer.
      for(let i=0;i<12;i++) {
        const t=end-exposure*(1-(i+.5)/12);
        m.fall(m.height-.5*9.80665*t*t,false);
        reference.globalAlpha=1/(i+1);draw(reference);
      }
      m.fall(0,false);draw(still);
      const a=pixels(actual),r=pixels(reference),z=pixels(still);
      let error=0,staticError=0;
      for(let i=0;i<r.length;i+=4) {error+=(a[i]-r[i])**2;staticError+=(z[i]-r[i])**2;}
      const info=m.gl.info;info.autoReset=false;info.reset();
      m.fallFrame(m.height,Math.sqrt(2*(m.height-.3)/9.80665),exposure);
      const calls=info.render.calls;info.autoReset=true;
      return {rms:Math.sqrt(4*error/r.length),staticRms:Math.sqrt(4*staticError/r.length),calls};
    });
    assert.ok(paint.rms<9 && paint.rms<paint.staticRms/2,'Shutter differs from moving paint '+JSON.stringify(paint));
    if(w===402) assert.ok(paint.calls<100,'Out-of-view city drawn repeatedly '+paint.calls);
    assert.ok(poses>=3);
    console.log(w+'×'+h,hz+' Hz, release to impact:',(times.impact-times.release).toFixed(3),'ms;',poses,'intermediate arm poses');
  }
}
