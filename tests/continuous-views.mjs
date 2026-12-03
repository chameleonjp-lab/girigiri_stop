import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';

// Drive the normal Start/Retry callback, and sample what the WebGL canvas actually drew.
export async function checkContinuousViews(page, captureDir) {
  for (const [w,h] of [[402,700],[700,402]]) {
    await page.setViewportSize({width:w,height:h});
    const capture = captureDir && w===402;
    if(capture) await mkdir(captureDir,{recursive:true});
    await page.evaluate(()=>{
      const button=document.querySelector(document.querySelector('#home').hidden?'#again':'#start');
      if(button.disabled || !button.getClientRects().length) throw Error('Play button unavailable');
      button.click();
      const release=performance.now()+1800;
      window.step(release-600);
      window.step(release+1);
      const surface=document.createElement('canvas');
      surface.width=216;surface.height=216;
      window.sequence={
        start:release+approach.entryTime-12,ctx:surface.getContext('2d',{willReadFrequently:true}),
        wristError:0, middlePoses:0, bins:new Set(), frames:0, maxStep:0, maxScale:1, maxError:0, minContrast:255, arms:false
      };
      window.sequence.ctx.imageSmoothingQuality='high';
    });
    let n=0, result;
    do {
      result=await page.evaluate(({n,steps})=>{
        const s=window.sequence, size=72, side=s.ctx.canvas.width;
        for(let i=0;i<steps;i++){
          const wall=s.start+(n+i)*1000/60;
          window.step(wall);
          if(document.body.dataset.view==='wake') {
            s.wakeStart??=wall;
            const ms=wall-s.wakeStart;
            if(ms>=142) {
              const t=Math.max(0,Math.min(1,(ms-260)/(340/3)));
              const ease=t*t*t*(t*(6*t-15)+10);
              const wrist=model.arms.getObjectByName('wrist').getWorldPosition(new THREE.Vector3());
              s.wristError=Math.max(s.wristError,Math.abs(wrist.z-(-.057-.393*ease)));
              if(t>0 && t<1) s.middlePoses++;
            }
            continue;
          }
          if(document.body.dataset.view!=='fall' || model.groundGap.value>.3) continue;
          const d=model.groundGap.value*1000, height=model.first.position.y-model.zero.y;
          if(s.last===0) continue;
          s.arms ||= model.arms.visible;
          s.ctx.drawImage(model.gl.domElement,0,0,side,side);
          const raw=s.ctx.getImageData(0,0,side,side).data;
          // Average a known area on both engines before matching texture coordinates.
          // A single bilinear sample otherwise aliases individual grains as they move.
          const pixels=new Float32Array(size*size);
          for(let y=0;y<side;y++) for(let x=0;x<side;x++)
            pixels[Math.floor(y/3)*size+Math.floor(x/3)]+=raw[(y*side+x)*4]/9;
          let min=255,max=0,sum=0,count=0;
          const ratio=height/(s.height??height);
          for(let y=1;y<size-1;y++) for(let x=1;x<size-1;x++) {
            const v=pixels[y*size+x];
            min=Math.min(min,v);max=Math.max(max,v);
            if(!s.previous) continue;
            // Project each ground sample into the preceding frame, then compare brightness.
            const px=(x+.5-size/2)*ratio+size/2-.5, py=(y+.5-size/2)*ratio+size/2-.5;
            const left=Math.floor(px),top=Math.floor(py),fx=px-left,fy=py-top;
            const j=top*size+left, p=s.previous;
            const above=p[j]*(1-fx)+p[j+1]*fx;
            const below=p[j+size]*(1-fx)+p[j+size+1]*fx;
            sum+=(v-above*(1-fy)-below*fy)**2;count++;
          }
          if(s.previous) {
            if(d>s.last+1e-8) throw Error('Distance increased at '+d);
            s.maxStep=Math.max(s.maxStep,s.last-d);
            s.maxScale=Math.max(s.maxScale,1/ratio);
            s.maxError=Math.max(s.maxError,Math.sqrt(sum/count));
          }
          s.minContrast=Math.min(s.minContrast,max-min);
          s.frames++;s.bins.add(Math.ceil(d));s.last=d;s.height=height;s.previous=pixels;
        }
        return {done:!document.querySelector('#result').hidden, bins:s.bins.size,frames:s.frames,
          maxStep:s.maxStep,maxScale:s.maxScale,maxError:s.maxError,minContrast:s.minContrast,arms:s.arms,
          wristError:s.wristError,middlePoses:s.middlePoses,view:document.body.dataset.view};
      },{n,steps:capture?1:10});
      if(capture) await page.screenshot({path:captureDir+'/'+String(n).padStart(4,'0')+'.jpg',type:'jpeg',quality:91});
      n+=capture?1:10;
      assert.ok(n<650,'Contact sequence did not finish');
    } while(!result.done);
    console.log('Rendered approach',w,h,result);
    assert.equal(result.view,'wake');
    assert.equal(result.bins,301);
    assert.ok(result.middlePoses>=6 && result.wristError<.0001,'Wake timing or hand anchor drifted');
    assert.equal(result.arms,false);
    assert.ok(result.maxStep<=1);
    assert.ok(result.maxScale<1.11,'Sudden magnification');
    assert.ok(result.minContrast>12,'Missing paint texture');
    assert.ok(result.maxError<16,'Discontinuous road pixels');
  }
}
