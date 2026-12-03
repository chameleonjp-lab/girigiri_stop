import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import course from './course.json';
import { FallExposure } from './fall-exposure';
import { distanceAt, gravity } from './run';
import { WakeSleeve } from './wake-sleeve';
import { apronHalfWidth, closeRoadLayer, prepareRoadDetail } from './road-detail';

const smooth = (v: number) => T.MathUtils.smoothstep(v, 0, 1);
const vec = () => new T.Vector3();
const point = vec();
function required(root: T.Object3D, name: string) {
  const o = root.getObjectByName(name);
  if (!o) throw Error('モデルに '+name+' がありません');
  return o;
}
function box(parent:T.Object3D, size:number[], pos:number[], color:string, roughness=.8) {
  const m = new T.Mesh(new T.BoxGeometry(size[0],size[1],size[2]),
    new T.MeshStandardMaterial({color,roughness}));
  m.position.fromArray(pos); parent.add(m); return m;
}
function capsule(parent:T.Object3D, radius:number, length:number, x:number,y:number,z:number,color:string) {
  const m = new T.Mesh(new T.CapsuleGeometry(radius,length,5,15),new T.MeshStandardMaterial({color}));
  m.position.set(x,y,z); parent.add(m); return m;
}
export type Guide = {top:number; base:number; x:number; groundX:number; pixelsPerMeter:number};
export type Rect = {x:number;y:number;w:number;h:number};

export class World {
  readonly gl: T.WebGLRenderer;
  private readonly exposure: FallExposure;
  private readonly streetBounds: {mesh:T.Mesh; box:T.Box3}[] = [];
  private readonly outsideShutter: T.Mesh[] = [];
  readonly outside=new T.Scene();
  readonly first=new T.PerspectiveCamera(55,1,.003,500);
  readonly side=new T.OrthographicCamera();
  readonly figure=new T.Group();
  readonly body=new T.Group();
  readonly arms=new T.Group();
  readonly rail=new T.Group();
  readonly forehead=vec();
  readonly zero=vec();
  readonly handMixers: {mixer:T.AnimationMixer; action:T.AnimationAction}[]=[];
  private readonly reachMorphs: {mesh:T.Mesh; index:number}[]=[];
  private readonly sleeveRoots: T.Object3D[] = [];
  private readonly wrists: {hand:T.Group; rest:T.Vector3; open:T.Vector3; restQ:T.Quaternion; openQ:T.Quaternion}[]=[];
  private bakedHands:{mount:T.Group;animated:T.Object3D;still:T.Group}[]=[];
  private reaching=false;
  private gripBones:T.Object3D[]=[];
  private roadSection?:T.Mesh;
  height=0;
  width=1; heightPx=1;
  private bedroom?:T.Scene;
  private roomCam=new T.PerspectiveCamera(62,1,.01,12);
  private wakeSleeve?: WakeSleeve;
  private leftSleeve!: T.Object3D;
  private originalSleeve: T.Object3D[] = [];
  private readonly groundGap={value:64};
  private overlayArm?:T.Object3D;
  private standHeight=0;
  private lastHand=-1;
  constructor(canvas:HTMLCanvasElement) {
    this.gl=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
    this.exposure=new FallExposure(this.gl);
    this.gl.toneMapping=T.ACESFilmicToneMapping;
    this.gl.toneMappingExposure=1.02;
    this.outside.background=new T.Color('#b9cddd');
    this.outside.fog=new T.FogExp2('#b9cddd',.005);
    this.gl.setPixelRatio(Math.min(devicePixelRatio,1.5));
  }
  async load() {
    const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const [street,player,sleeves,left,right]=await Promise.all(
      ['street','player','arms','hand_L','hand_R'].map(n=>loader.loadAsync('./models/'+n+'.glb')));
    const sectionMap=await prepareRoadDetail(street.scene,this.groundGap);
    this.outside.add(street.scene,this.figure);
    street.scene.updateMatrixWorld(true);
    street.scene.traverse(node=>{
      if(!(node instanceof T.Mesh)) return;
      node.geometry.computeBoundingBox();
      const box=node.geometry.boundingBox!.clone().applyMatrix4(node.matrixWorld);
      this.streetBounds.push({mesh:node,box});
    });
    required(street.scene,'ROAD_ZERO').getWorldPosition(this.zero);
    this.figure.add(this.body,this.arms);
    this.body.add(player.scene);
    // Complete the original upper torso for the pull-back at roof height.
    const belt=box(this.body,[.27,.09,.15],[0,.62,.04],'#292c32');
    belt.rotation.z=.025;
    for (const s of [-1,1]) {
      const leg=capsule(this.body,.072,.54,s*.078,.93,.05,'#30343c');
      leg.rotation.x=s*.07;
      capsule(this.body,.056,.27,s*.084,1.34,.065+s*.023,'#30343c');
      const shoe=capsule(this.body,.061,.105,s*.087,1.55,-.006+s*.035,'#202327');
      shoe.rotation.x=1.22;
    }
    for(const [side,hand] of [['L',left],['R',right]] as const) {
      const sleeve=required(sleeves.scene,'ARM_'+side);
      sleeve.position.set(0,0,0); this.arms.add(sleeve); this.sleeveRoots.push(sleeve);
      sleeve.traverse(o=>{
        if(o instanceof T.Mesh && o.morphTargetDictionary?.FallReach!==undefined)
          this.reachMorphs.push({mesh:o,index:o.morphTargetDictionary.FallReach});
      });
      const cfg=course.mounts[side], mount=new T.Group();
      mount.position.fromArray(cfg.position); mount.quaternion.fromArray(cfg.quat);
      mount.scale.setScalar(cfg.wristScale); mount.add(hand.scene); sleeve.add(mount);
      const sign=side==='R'?1:-1;
      const openQ=new T.Quaternion().setFromAxisAngle(new T.Vector3(0,1,0),sign*T.MathUtils.degToRad(86)).multiply(mount.quaternion);
      this.wrists.push({hand:mount,rest:mount.position.clone(),restQ:mount.quaternion.clone(),
        open:new T.Vector3(sign*.185,.069,.102),openQ});
      hand.scene.traverse(o=>{
        if (!(o instanceof T.Mesh)) return;
        const materials=Array.isArray(o.material)?o.material:[o.material];
        for(const m of new Set(materials)) {
          if(m.userData.colorFitted || !(m instanceof T.MeshStandardMaterial)) continue;
          const mix=/nail/i.test(m.name)?.4:1;
          m.color.multiply(new T.Color().fromArray(cfg.color.map(v=>1+(v-1)*mix)));
          m.userData.colorFitted=true;
        }
        if(o instanceof T.SkinnedMesh) o.frustumCulled=false;
      });
      const mixer=new T.AnimationMixer(hand.scene);
      const action=mixer.clipAction(T.AnimationClip.findByName(hand.animations,'Fist_Full'));
      action.setLoop(T.LoopOnce,1); action.clampWhenFinished=true; action.play();
      this.handMixers.push({mixer,action});
      this.gripBones.push(required(hand.scene,'middle_PIP'));
    }
    this.leftSleeve=required(this.arms,'V02_Sleeve_L');
    this.originalSleeve = ['V02_Sleeve_L','V02_Cuff_L','V08_WristPlug_L'].map(n=>required(this.arms,n));
    this.hands(0);
    // During free fall the finger pose is constant. Bake the evaluated v10 skin once
    // so the GPU doesn't repeat skinning or fetch corrective shapes for every frame.
    this.figure.updateMatrixWorld(true);
    for(const {hand:mount} of this.wrists) {
      const animated=mount.children[0], still=new T.Group();
      mount.updateWorldMatrix(true,true);
      const inverse=mount.matrixWorld.clone().invert();
      animated.traverse(o=>{
        if(!(o instanceof T.Mesh)) return;
        if(o instanceof T.SkinnedMesh) o.skeleton.update();
        const old=o.geometry, geometry=new T.BufferGeometry(), count=old.attributes.position.count;
        const positions=new Float32Array(count*3);
        for(let i=0;i<count;i++) o.getVertexPosition(i,point).toArray(positions,i*3);
        geometry.setAttribute('position',new T.BufferAttribute(positions,3));
        if(old.index) geometry.setIndex(old.index);
        if(old.attributes.uv) geometry.setAttribute('uv',old.attributes.uv);
        geometry.computeVertexNormals();
        const mesh=new T.Mesh(geometry,o.material);mesh.applyMatrix4(inverse.clone().multiply(o.matrixWorld));still.add(mesh);
      });
      this.bakedHands.push({mount,animated,still});
    }
    this.reach(true);
    // The near pass can include still-visible fingers on approach to the apron.
    this.arms.traverse(part=>part.layers.enable(closeRoadLayer));
    this.figure.updateMatrixWorld(true);
    // Inspect the decoded vertices (including skinning) once, before opening input.
    const minimum=this.lowest(this.figure);
    if(!minimum.names.includes('V04_Head_hm08_skin_and_ears')) throw Error('額の姿勢を確認できません');
    this.forehead.copy(minimum.position);
    this.figure.position.set(this.zero.x-this.forehead.x,course.roofHeight,this.zero.z-this.forehead.z);
    this.standHeight=this.figure.position.y;
    this.height=this.figure.position.y+this.forehead.y-this.zero.y;
    const hemi=new T.HemisphereLight('#d3e5ff','#958375',.84);
    const sun=new T.DirectionalLight('#fff1dd',2.25);
    const [x,y,z]=course.sun; sun.position.set(x,z,-y).multiplyScalar(65);
    const fill=new T.DirectionalLight('#e4efff',1.2);fill.position.set(-6,4,3);
    for (const light of [hemi,sun,fill]) light.layers.enable(closeRoadLayer);
    this.outside.add(hemi,sun,fill);
    // Side cameras below the pavement see the material beneath the surveyed road surface.
    this.roadSection=box(this.outside,[.01,250,400],[this.zero.x+.005,this.zero.y-125,this.zero.z],'#393733');
    // A cut through the 0.5 m survey tile exposes the paint rim viewed edge-on.
    // Its upper surface coincides with the scoring plane.
    box(this.roadSection,[.012,.001,.50],[0,125-.0005,0],'#d1cbc0');
    const sectionMaterial=this.roadSection.material as T.MeshStandardMaterial;
    sectionMaterial.color.set('#dbd5d0');
    sectionMaterial.map=sectionMap;
    this.roadSection.visible=false;
    this.rail.position.set(0,this.standHeight,.32); this.outside.add(this.rail);
    box(this.outside,[9,.22,4.9],[-2.85,this.standHeight-.11,2.77],'#99948b');
    for(const x of [-1.45,1.45]) box(this.rail,[.045,.93,.045],[x,.465,0],'#596268',.36);
    box(this.rail,[3.05,.054,.054],[0,.93,0],'#707b81',.32);
    box(this.rail,[2.9,.022,.024],[0,.44,0],'#6f787d',.36);
    this.resize(); this.wake(0); this.intro(.52); this.fall(this.height,false);
    this.measure(.037,{x:0,y:0,w:this.width,h:this.heightPx});
    this.fallFrame(this.height,Math.sqrt(2*this.height/gravity),1/120);
    this.gl.getContext().finish(); // uploads and the first stop render are complete before Start
    const start=performance.now();
    this.fall(12,false);this.gl.getContext().finish();
    const cost=performance.now()-start;
    if(cost>28) {
      this.gl.setPixelRatio(Math.max(.6,this.gl.getPixelRatio()*Math.sqrt(20/cost)));
      this.resize();
      this.fall(this.height,true);this.gl.getContext().finish();
    }
    this.intro(0);
  }
  lowest(group:T.Object3D) {
    let min=Infinity; const result=vec(); let names:string[]=[];
    group.updateWorldMatrix(true,true);
    group.traverse(o=>{
      if(!(o instanceof T.Mesh)) return;
      if(o instanceof T.SkinnedMesh) o.skeleton.update();
      const n=o.geometry.getAttribute('position').count;
      for(let i=0;i<n;i++) {
        o.getVertexPosition(i,point).applyMatrix4(o.matrixWorld);
        if(point.y>=min) continue;
        min=point.y; result.copy(point); names=[];
        for(let node:T.Object3D|null=o;node;node=node.parent) names.push(node.name);
      }
    });
    return {position:result,names};
  }
  syncSize() {
    if(this.gl.domElement.clientWidth!==this.width || this.gl.domElement.clientHeight!==this.heightPx) this.resize();
  }
  resize() {
    this.width=Math.max(1,this.gl.domElement.clientWidth);
    this.heightPx=Math.max(1,this.gl.domElement.clientHeight);
    this.gl.setSize(this.width,this.heightPx,false);
  }
  private viewport(r?:Rect) {
    const a=r??{x:0,y:0,w:this.width,h:this.heightPx};
    const bottom=this.heightPx-a.y-a.h;
    this.gl.setViewport(a.x,bottom,a.w,a.h);this.gl.setScissor(a.x,bottom,a.w,a.h);
    this.gl.setScissorTest(!!r);
  }
  private reach(active:boolean) {
    if(this.reaching===active) return;
    this.reaching=active;
    for(const {mount,animated,still} of this.bakedHands) {
      mount.remove(active?animated:still);mount.add(active?still:animated);
    }
    for(const {mesh,index} of this.reachMorphs) mesh.morphTargetInfluences![index]=Number(active);
    for(const {hand,rest,open,restQ,openQ} of this.wrists) {
      hand.position.copy(active?open:rest);
      hand.quaternion.copy(active?openQ:restQ);
    }
  }
  private hands(grip:number) {
    if(grip===this.lastHand) return;
    this.lastHand=grip;
    for(const {mixer,action} of this.handMixers) {
      action.time=(1+grip*47)/30;
      mixer.update(0);
    }
  }
  private firstLens(near=.003) {
    const aspect=this.width/this.heightPx;
    this.first.layers.set(0);
    this.first.aspect=aspect;
    this.first.near=near;
    this.first.fov=T.MathUtils.radToDeg(2*Math.atan(18/course.lens*Math.max(1,1/aspect)));
    this.first.updateProjectionMatrix();
  }
  private place(distance:number) {
    this.groundGap.value=distance;
    for(const part of this.originalSleeve) part.visible=true;
    this.sleeveRoots[1].visible=true;
    for(const sleeve of this.sleeveRoots) sleeve.position.x=0;
    this.figure.position.set(this.zero.x-this.forehead.x,this.zero.y+distance-this.forehead.y,this.zero.z-this.forehead.z);
    this.figure.rotation.set(0,0,0); this.arms.position.set(0,0,0);
    this.arms.rotation.set(0,0,0);
    if(this.arms.parent!==this.figure) this.figure.add(this.arms);
  }
  intro(t:number) {
    const reach=smooth(t/.48),tip=smooth((t-.54)/.46);
    this.viewport(); this.firstLens();
    this.body.visible=false;this.arms.visible=t>0;this.figure.visible=true;
    this.roadSection!.visible=false;this.reach(false);
    this.rail.rotation.x=-tip*1.45;
    const h=this.standHeight;
    this.first.position.set(0,h+1.76-.38*reach-1.26*tip,.92-.27*reach-.65*tip);
    this.first.up.set(0,1,-tip*.001);
    this.first.lookAt(0,h-4.5-1.2*reach-2*tip,-1.5*(1-tip));
    this.place(this.height); this.hands(reach*(1-tip));
    this.arms.rotation.x=.95-tip*.7;
    // The two knuckles follow the actual hinge as the load bends the rail.
    this.figure.position.set(0,0,0);
    this.figure.updateWorldMatrix(true,true);
    const grip=vec().add(this.gripBones[0].getWorldPosition(vec())).add(this.gripBones[1].getWorldPosition(vec())).multiplyScalar(.5);
    const bar=this.rail.localToWorld(vec().set(0,.942,.014));
    this.figure.position.copy(bar).sub(grip);
    this.figure.position.y-=.24*(1-reach);
    this.figure.position.z+=.83*(1-reach);
    this.gl.render(this.outside,this.first);
  }
  private cameraClearance(distance:number) {
    return distance+.00045+(.12-.00045)*smooth(distance/.30);
  }
  fall(distance:number, hideArms:boolean) {
    this.place(distance); this.viewport(); this.rail.rotation.x=-1.45;
    this.body.visible=false;this.arms.visible=!hideArms && distance>.3;this.reach(true);this.roadSection!.visible=false;
    // Let the fingertips slide out of view before the 300 mm cutoff.
    const withdraw=.20*(1-smooth((distance-.30)/.70));
    this.sleeveRoots[0].position.x=-withdraw;
    this.sleeveRoots[1].position.x=withdraw;
    // Move continuously from eye height to the forehead camera near contact.
    // At zero a sub-millimetre clearance keeps the surveyed road in front of the lens.
    const clearance=this.cameraClearance(distance);
    this.firstLens(Math.min(.003,clearance*.22));
    const halfHeight=clearance*Math.tan(T.MathUtils.degToRad(this.first.fov/2));
    if (halfHeight*Math.max(1,this.first.aspect)<apronHalfWidth)
      this.first.layers.set(closeRoadLayer);
    this.first.position.set(this.zero.x,this.zero.y+clearance,this.zero.z);
    this.first.up.set(0,0,-1); this.first.lookAt(this.zero);
    this.gl.render(this.outside,this.first);
  }
  fallFrame(height:number, end:number, duration:number) {
    const distance=distanceAt(height,end);
    if(distance>=10 || duration<=0) {
      this.fall(distance,false);
      return;
    }
    const start=Math.max(0,end-duration);
    const travel=distanceAt(height,start)-distance;
    // Distant features move little. More samples resolve the paint when it
    // rapidly fills the view. A long stall never creates an unbounded exposure.
    const count=Math.min(12,Math.max(2,Math.ceil(8*travel/Math.max(.025,distance))));
    // The downward camera approaches a fixed point. Every later view in this
    // shutter fits inside the first view's cone. Use tight static mesh bounds
    // once per frame; elongated city meshes have much looser bounding spheres.
    const y=this.zero.y+this.cameraClearance(distanceAt(height,start));
    const aspect=this.width/this.heightPx;
    const tanY=18/course.lens*Math.max(1,1/aspect);
    for(const {mesh,box} of this.streetBounds) {
      const halfZ=(y-box.min.y)*tanY, halfX=halfZ*aspect;
      if(mesh.visible && (halfZ<0 || box.max.x<this.zero.x-halfX || box.min.x>this.zero.x+halfX ||
          box.max.z<this.zero.z-halfZ || box.min.z>this.zero.z+halfZ)) {
        mesh.visible=false;
        this.outsideShutter.push(mesh);
      }
    }
    try {
      this.exposure.render(this.gl,count,fraction=>{
        this.fall(distanceAt(height,start+fraction*(end-start)),false);
      });
    } finally {
      for(const mesh of this.outsideShutter) mesh.visible=true;
      this.outsideShutter.length=0;
    }
  }
  measure(distance:number,rect:Rect):Guide {
    this.place(distance); this.body.visible=true; this.arms.visible=false;this.roadSection!.visible=true;
    this.viewport(rect);
    const a=rect.w/rect.h;
    // One common close-up scale preserves head size when comparing small gaps.
    const span=Math.max(.60,.34/a,distance*1.22+.22);
    const center=this.zero.y+distance*.5+.078;
    const cam=this.side;
    cam.top=span/2;cam.bottom=-span/2;cam.left=-span*a/2;cam.right=span*a/2;
    cam.near=.005;cam.far=23;
    cam.position.set(this.zero.x-2.15,center,this.zero.z+.32);cam.up.set(0,1,0);
    cam.lookAt(this.zero.x,center,this.zero.z);
    cam.updateProjectionMatrix();
    this.gl.render(this.outside,cam);
    const top=this.figure.localToWorld(point.copy(this.forehead)).project(cam);
    const headX=rect.x+(top.x+1)*rect.w/2, headY=rect.y+(1-top.y)*rect.h/2;
    const ground=point.copy(this.zero).project(cam);
    return {x:headX,top:headY,base:rect.y+(1-ground.y)*rect.h/2,
      groundX:rect.x+(ground.x+1)*rect.w/2,pixelsPerMeter:rect.h/span};
  }
  private makeRoom() {
    const room=new T.Scene(); room.background=new T.Color('#171923');
    // Ceiling seen from the pillow, a lit wall sconce and the upper window recess.
    box(room,[6,4.4,.07],[0,.1,-2.35],'#53505a');
    box(room,[6,.11,.16],[0,-.66,-2.19],'#635446');
    box(room,[6,2,.09],[0,-1.72,-2.14],'#424354');
    box(room,[.85,.78,.075],[-.81,-.89,-2.02],'#242533');
    const pane=box(room,[.72,.63,.08],[-.81,-.89,-1.98],'#263951');
    const pm=pane.material as T.MeshStandardMaterial; pm.emissive.set('#182235');
    box(room,[.035,.65,.085],[-.81,-.89,-1.93],'#282937');
    box(room,[.74,.04,.085],[-.81,-.88,-1.93],'#282937');
    const disk=new T.Mesh(new T.CylinderGeometry(.26,.27,.06,48),new T.MeshStandardMaterial({color:'#8f826b',roughness:.55}));
    disk.rotation.x=Math.PI/2;disk.position.set(.35,.52,-2.22);room.add(disk);
    const dome=new T.Mesh(new T.SphereGeometry(.21,40,24),new T.MeshStandardMaterial({color:'#d7b590',emissive:'#805e3d',roughness:.48}));
    dome.scale.z=.32;dome.position.set(.35,.52,-2.16);room.add(dome);
    const bulb=new T.Mesh(new T.SphereGeometry(.077,20,14),new T.MeshBasicMaterial({color:'#ffc985'}));
    bulb.scale.setScalar(.38);bulb.position.set(.35,.48,-2.08);room.add(bulb);
    const glow=new T.PointLight('#ffb363',1.85,5,2);
    glow.position.set(.35,.48,-1.78);
    const bounce=new T.PointLight('#ffdab3',.44,2,2);bounce.position.set(-.15,.20,.15);
    room.add(glow,bounce,new T.HemisphereLight('#9eb2dd','#303144',.7));
    this.overlayArm=new T.Group(); room.add(this.overlayArm); this.bedroom=room;
  }
  wake(progress:number) {
    if(!this.bedroom) this.makeRoom();
    this.viewport();
    if(this.arms.parent!==this.overlayArm) this.overlayArm!.add(this.arms);
    this.arms.visible=true;
    this.reach(false);
    if(!this.wakeSleeve) {
      this.hands(0);
      this.wakeSleeve=new WakeSleeve(this.leftSleeve,this.arms,this.wrists[0].hand);
      this.bedroom!.add(this.wakeSleeve.mesh);
    }
    for(const part of this.originalSleeve) part.visible=false;
    for(const sleeve of this.sleeveRoots) sleeve.position.x=0;
    this.sleeveRoots[1].visible=false;
    this.hands(.18*(1-smooth(progress)));
    this.wakeSleeve.pose(this.arms,progress);
    this.roomCam.aspect=this.width/this.heightPx;this.roomCam.updateProjectionMatrix();
    this.roomCam.position.set(0,0,.19);this.roomCam.lookAt(0,-.04,-2);
    this.gl.render(this.bedroom!,this.roomCam);

  }
}
