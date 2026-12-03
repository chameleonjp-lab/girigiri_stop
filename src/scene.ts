import * as T from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer/decoder';
import course from './course.json';

const clamp = T.MathUtils.clamp;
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
export type Guide = {top:number; base:number; x:number; groundX:number};
export type Rect = {x:number;y:number;w:number;h:number};

export class World {
  readonly gl: T.WebGLRenderer;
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
  height=0;
  width=1; heightPx=1;
  private bedroom?:T.Scene;
  private roomCam=new T.PerspectiveCamera(62,1,.01,12);
  private overlayArm?:T.Object3D;
  private standHeight=0;
  private lastHand=-1;
  constructor(canvas:HTMLCanvasElement) {
    this.gl=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'high-performance'});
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
    this.outside.add(street.scene,this.figure);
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
      sleeve.position.set(0,0,0); this.arms.add(sleeve);
      const cfg=course.mounts[side], mount=new T.Group();
      mount.position.fromArray(cfg.position); mount.quaternion.fromArray(cfg.quat);
      mount.scale.setScalar(cfg.wristScale); mount.add(hand.scene); sleeve.add(mount);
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
    }
    this.hands(0);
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
    this.outside.add(hemi,sun);
    this.rail.position.set(0,this.standHeight,.32); this.outside.add(this.rail);
    box(this.outside,[9,.22,4.9],[-2.85,this.standHeight-.11,2.77],'#99948b');
    for(const x of [-1.45,1.45]) box(this.rail,[.045,.93,.045],[x,.465,0],'#596268',.36);
    box(this.rail,[3.05,.054,.054],[0,.93,0],'#707b81',.32);
    box(this.rail,[2.9,.022,.024],[0,.44,0],'#6f787d',.36);
    this.resize(); this.intro(0); this.fall(this.height,false);
    this.measure(.037,{x:0,y:0,w:this.width,h:this.heightPx});
    this.gl.getContext().finish(); // uploads and the first stop render are complete before Start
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
  private hands(grip:number) {
    if(grip===this.lastHand) return;
    this.lastHand=grip;
    for(const {mixer,action} of this.handMixers) {
      action.time=(1+grip*47)/30;
      mixer.update(0);
    }
  }
  private firstLens() {
    const aspect=this.width/this.heightPx;
    this.first.aspect=aspect;
    this.first.fov=T.MathUtils.radToDeg(2*Math.atan(18/course.lens*Math.max(1,1/aspect)));
    this.first.updateProjectionMatrix();
  }
  private place(distance:number) {
    this.figure.position.set(this.zero.x-this.forehead.x,this.zero.y+distance-this.forehead.y,this.zero.z-this.forehead.z);
    this.figure.rotation.set(0,0,0); this.arms.position.set(0,0,0);
    this.arms.rotation.set(0,0,0);
    if(this.arms.parent!==this.figure) this.figure.add(this.arms);
    this.hands(0);
  }
  intro(t:number) {
    const reach=smooth(t/.48),tip=smooth((t-.54)/.46);
    this.viewport(); this.firstLens();
    this.body.visible=false;this.arms.visible=true;this.figure.visible=true;
    this.rail.rotation.x=-tip*1.45;
    const h=this.standHeight;
    this.first.position.set(0,h+1.48-.38*reach-1.00*tip,1.24-.59*reach-.65*tip);
    this.first.up.set(0,1,-tip*.001);
    this.first.lookAt(0,h+.58-.72*reach-5*tip,-2.55+2.55*tip);
    this.place(this.height); this.hands(reach*(1-tip));
    this.figure.position.set(0,h+.76-.67*tip,.34+.38*(1-reach)-.36*tip);
    this.arms.rotation.x=-.85*(1-tip);
    this.gl.render(this.outside,this.first);
  }
  fall(distance:number, hideArms:boolean) {
    this.place(distance); this.viewport(); this.firstLens();this.rail.rotation.x=-1.45;
    this.body.visible=false;this.arms.visible=!hideArms;
    this.first.position.set(this.zero.x,this.zero.y+distance+.12,this.zero.z);
    this.first.up.set(0,0,-1); this.first.lookAt(this.zero);
    this.gl.render(this.outside,this.first);
  }
  measure(distance:number,rect:Rect):Guide {
    this.place(distance); this.body.visible=true; this.arms.visible=false;
    this.viewport(rect);
    const a=rect.w/rect.h;
    const span=Math.max(.205,distance*1.24+Math.min(.85,.065+distance*.18),.195/a);
    const center=distance*.5+Math.min(.19,.028+distance*.055);
    const cam=this.side;
    cam.top=span/2;cam.bottom=-span/2;cam.left=-span*a/2;cam.right=span*a/2;
    cam.near=.005;cam.far=400;
    cam.position.set(-2.15,center+.092,.005);cam.up.set(0,1,0);cam.lookAt(0,center,0);
    cam.updateProjectionMatrix();
    this.gl.render(this.outside,cam);
    const top=point.copy(this.zero);top.y+=distance;top.project(cam);
    const headX=rect.x+(top.x+1)*rect.w/2, headY=rect.y+(1-top.y)*rect.h/2;
    const ground=point.copy(this.zero).project(cam);
    return {x:headX,top:headY,base:rect.y+(1-ground.y)*rect.h/2,groundX:rect.x+(ground.x+1)*rect.w/2};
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
    box(room,[.17,.23,.15],[.57,-.69,-1.98],'#887762');
    const bulb=new T.Mesh(new T.SphereGeometry(.077,20,14),new T.MeshBasicMaterial({color:'#ffc985'}));
    bulb.position.set(.57,-.66,-1.87);room.add(bulb);
    const glow=new T.PointLight('#ffb363',4.2,5,2);
    glow.position.set(.53,-.55,-1.65); room.add(glow,new T.HemisphereLight('#9eb2dd','#303144',.52));
    this.overlayArm=new T.Group(); room.add(this.overlayArm); this.bedroom=room;
  }
  wake(progress:number) {
    if(!this.bedroom) this.makeRoom();
    const t=smooth(progress);
    this.viewport();
    this.overlayArm!.add(this.arms); this.arms.visible=true;
    this.hands(.35*(1-t));
    this.arms.position.set(.045,-.39+.28*t,-.35-.04*t);
    this.arms.rotation.set(-1.20+.31*t,.13,-.22);
    const other=required(this.arms,'ARM_L');other.visible=false;
    this.roomCam.aspect=this.width/this.heightPx;this.roomCam.updateProjectionMatrix();
    this.roomCam.position.set(0,0,.19);this.roomCam.lookAt(0,-.04,-2);
    this.gl.render(this.bedroom!,this.roomCam);
    other.visible=true;
  }
}
