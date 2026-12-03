import assert from 'node:assert/strict';

// Render the production model as a white silhouette on black. The expected
// endpoint comes from visible pixels, independently of the guide calculation.
export async function checkGroundViews(page) {
  for (const [w,h] of [[402,700],[700,402],[874,402]]) {
    await page.setViewportSize({width:w,height:h});
    const result=await page.evaluate(({w,h})=>{
      const m=window.model,T=window.THREE;
      m.resize();
      const target=new T.WebGLRenderTarget(w,h);
      const rgba=new Uint8Array(w*h*4);
      const white=new T.MeshBasicMaterial({color:0xffffff});
      function read(scene,camera) {
        m.gl.setRenderTarget(target);
        m.gl.render(scene,camera);
        m.gl.readRenderTargetPixels(target,0,0,w,h,rgba);
        m.gl.setRenderTarget(null);
      }
      const close=[];
      for(const mm of [1100,650,301,300.01,300,299.99,108,37,1,0]) {
        m.fall(mm/1000,false);
        const arms=m.arms.visible;
        read(m.outside,m.first);
        const calls=m.gl.info.render.calls;
        // Force the hands on: they must still leave no pixel in the forehead view.
        m.arms.visible=true;
        read(m.outside,m.first);
        const withArms=rgba.slice();
        let layerDifference=0, grainEnergy=0, pairs=0;
        if(m.first.layers.mask!==1) {
          // Compare the ordinary city render pixel for pixel with the close road pass.
          m.first.layers.set(0);
          read(m.outside,m.first);
          for(let i=0;i<rgba.length;i++) if(withArms[i]!==rgba[i]) layerDifference++;
          const stride=4;
          for(let y=Math.floor(h*.3);y<h*.7;y+=2) for(let x=Math.floor(w*.2);x<w*.8;x+=2) {
            const index=(y*w+x)*4, v=rgba[index];
            grainEnergy+=(v-rgba[index+stride*4])**2+(v-rgba[index+stride*w*4])**2;
            pairs+=2;
          }
        }
        m.arms.visible=false;
        read(m.outside,m.first);
        let changed=0,min=255,max=0;
        for(let i=0;i<rgba.length;i+=4) {
          if(withArms[i]!==rgba[i]||withArms[i+1]!==rgba[i+1]||withArms[i+2]!==rgba[i+2]) changed++;
          min=Math.min(min,rgba[i]);max=Math.max(max,rgba[i]);
        }
        close.push({mm,arms,changed,calls,layerDifference,grain:Math.sqrt(grainEnergy/(pairs||1)),contrast:max-min,height:m.first.position.y-m.zero.y,near:m.first.near});
      }
      const sides=[];
      for(const mm of [1,37,108,300,500,920]) {
        const guide=m.measure(mm/1000,{x:0,y:0,w,h});
        const bg=m.outside.background;
        const hidden=m.outside.children.filter(o=>o!==m.figure && o.visible);
        hidden.forEach(o=>o.visible=false);m.outside.background=new T.Color(0);m.outside.overrideMaterial=white;
        read(m.outside,m.side);
        m.outside.overrideMaterial=null;m.outside.background=bg;hidden.forEach(o=>o.visible=true);
        let edge=-1;
        for(let px=Math.floor(guide.x)-2;px<=Math.ceil(guide.x)+2;px++) {
          for(let py=0;py<h;py++) {
            if(rgba[4*(py*w+px)]>127){edge=Math.max(edge,h-py);break;}
          }
        }
        sides.push({mm,error:Math.abs(guide.top-edge),rulerMm:1000*(guide.base-guide.top)/guide.pixelsPerMeter,
          scale:guide.pixelsPerMeter});
      }
      const wake=[];
      for(const t of [0,.15,.4,1]) {
        m.wake(t);
        const arm=m.arms.getObjectByName('ARM_L');
        const wrist=arm.getObjectByName('wrist').getWorldPosition(new T.Vector3());
        const tip=arm.getObjectByName('middle_DIP').getWorldPosition(new T.Vector3());
        const elbow=m.wakeSleeve.elbow;
        const upper=elbow.distanceTo(new T.Vector3(-.17,-.16,.058)), fore=elbow.distanceTo(wrist);
        const handError=wrist.distanceTo(m.wakeSleeve.wrist);
        wake.push({upper,fore,handError,depth:wrist.z,tipZ:tip.z,y:wrist.y,screen:wrist.project(m.roomCam).toArray()});
      }
      m.intro(.5);
      const restored=m.arms.parent===m.figure && m.arms.visible && m.arms.getObjectByName('V02_Sleeve_L').visible
        && m.arms.getObjectByName('ARM_R').visible;
      white.dispose();target.dispose();
      return {close,sides,wake,restored};
    },{w,h});
    for(const row of result.close) {
      // The lens is on the forehead, the lowest point of the body. Hands are behind it.
      assert.equal(row.arms,false,'arm visibility at '+row.mm);
      assert.equal(row.changed,0,'Hands in front of the forehead lens at '+JSON.stringify(row));
      assert.ok(Math.abs(row.height-row.mm/1000-.00045)<1e-9,'lens is not on the forehead at '+row.mm);
      assert.ok(row.contrast>12 && row.near<row.height,'road lost at '+JSON.stringify(row));
      assert.equal(row.layerDifference,0,'Road pass differs from full city at '+row.mm);
      if(row.mm<=300) {
        assert.ok(row.calls<=2,'Close view still submits the city');
      }
      if(row.mm<=1) {
        assert.ok(row.grain>5,'Fine paint structure is blurred at '+JSON.stringify(row));
      }
    }
    for(const row of result.sides) {
      assert.ok(row.error<=2,'forehead silhouette is off the ruler '+JSON.stringify(row));
      assert.ok(Math.abs(row.rulerMm-row.mm)<.0001);
    }
    assert.equal(result.sides[0].scale,result.sides[3].scale);
    const [start,,,end]=result.wake;
    assert.ok(result.wake.every((p,i,rows)=>Math.abs(p.screen[0])<1 && Math.abs(p.screen[1])<1 && (!i || p.depth<rows[i-1].depth)));
    assert.ok(start.depth-end.depth>.38 && start.depth-end.depth>2*(end.y-start.y) && end.tipZ<end.depth);
    for(const pose of result.wake) {
      assert.ok(Math.abs(pose.upper-.312)<1e-6 && Math.abs(pose.fore-.296)<1e-6 && pose.handError<1e-6);
    }
    assert.equal(result.restored,true);
    console.log(w+'×'+h,'maximum silhouette error (CSS px)',Math.max(...result.sides.map(r=>r.error)).toFixed(2),
      'camera height at 1 mm',(result.close.at(-2).height*1000).toFixed(3),'mm');
  }
}
