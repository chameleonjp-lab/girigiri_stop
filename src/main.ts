import { Run, Clock, distanceAt, eventTime, introMs, keepBest, readBest, contactHold, stopFrom, formatRecord, recordText } from './run';
import { World, type Rect, type Guide } from './scene';
import { Wind } from './audio';
import { detectDevice, copy } from './device';
import { checkMode, checkHeight, CheckProbe } from './check-mode';

function el<T extends HTMLElement=HTMLElement>(id:string) { return document.getElementById(id) as T; }
const canvas=el<HTMLCanvasElement>('world'), start=el<HTMLButtonElement>('start');
const clock=new Clock(), wind=new Wind(), pointers=new Set<number>();
let world:World, run:Run|null=null, best:number|null=null, frozenAt:number|null=null;
let saved=false, storageFailed=false, dirty=true, raf=0, ready=false, failedLoad=false;
let blockUntilUp=false;
const probe=checkMode?new CheckProbe():null;
let probeDone=false;
const device=detectDevice();
document.body.dataset.device=device;
el('how').innerHTML=copy[device].home;
// Game-clock times of the frames drawn in this fall, oldest first. A tap stops
// the picture that was on screen, like pausing a video. The first contact frame
// is included, so a tap once it is on screen fails.
let shown:number[]=[];
function onScreen(at:number) {
  let i=shown.length-1;
  while(i>=0 && shown[i]>at) i--;
  if(i<0) return null;
  // A frame drawn at shown[i] reaches the screen at the next refresh. Estimate
  // the refresh from recent frames, at most 1/30 s so that a stall is not
  // taken as one long refresh.
  let refresh=1000/30;
  for(let k=Math.max(1,i-3);k<=i;k++) {
    const gap=shown[k]-shown[k-1];
    if(gap>0) refresh=Math.min(refresh,gap);
  }
  if(at-shown[i]<refresh) return i>0?shown[i-1]:null;
  return shown[i];
}
try { best=readBest(localStorage); } catch { /* The current run still works with storage disabled. */ }
function bestText() {
  const b=best===null?'':`自己ベスト　${recordText(best)}`;
  document.querySelectorAll<HTMLElement>('.best').forEach(o=>o.textContent=storageFailed?'この端末に記録を保存できませんでした':b);
}
bestText();
function view(name:string,place:string,hint='') {
  if(document.body.dataset.view!==name) document.body.dataset.view=name;
  if(el('place').textContent!==place) el('place').textContent=place;
  if(el('hint').textContent!==hint) el('hint').textContent=hint;
}
function request() { if(!raf && ready && !document.hidden && clock.pausedAt===null) raf=requestAnimationFrame(frame); }
function begin() {
  if(failedLoad) { location.reload();return; }
  if(!ready || clock.pausedAt!==null) return;
  blockUntilUp=pointers.size>0; wind.unlock();wind.silence();
  // A focused button would take the Space key that stops the fall.
  if(document.activeElement instanceof HTMLElement) document.activeElement.blur();
  // Check mode starts the fall at once from its own height, without the roof.
  run=probe?new Run(checkHeight,clock.at(performance.now())-introMs):new Run(world.height,clock.at(performance.now()));
  probe?.reset();probeDone=false;
  frozenAt=null;shown=[];saved=storageFailed=false;
  el('home').hidden=true;el('result').hidden=true;el('guides').hidden=true;el('black').style.opacity='0';
  dirty=true;request();
}
function save() {
  if(saved || !run?.stop) return;
  saved=true;
  try {best=keepBest(run.stop.mm,localStorage);}
  catch {storageFailed=true;best=best===null?run.stop.mm:Math.min(best,run.stop.mm);}
  bestText();
}
function showResult(success:boolean) {
  el('result').hidden=false;
  const stop=run?.stop;
  if(success && stop) {
    el('caption').textContent='白線までの記録';
    const {value,unit:text}=formatRecord(stop.mm);
    el('record').textContent=value;
    const unit=document.createElement('small');unit.textContent=text;el('record').append(unit);
  } else {
    el('caption').textContent='……夢だった。';el('record').textContent='失敗　地面に触れてしまった';
  }
  bestText();
}
function rect():Rect {
  const result=el('result');
  const height=result.hidden?world.heightPx:result.getBoundingClientRect().top-canvas.getBoundingClientRect().top;
  return {x:0,y:0,w:world.width,h:Math.max(1,height)};
}
function drawGuides(g:Guide, label:string) {
  el('guides').hidden=false;
  const x=Math.min(world.width-86,g.x+Math.min(world.width*.16,87));
  const rule=(id:string,y:number,left:number)=>{
    const o=el(id);o.style.left=left+'px';o.style.top=y+'px';o.style.width=Math.max(2,x-left+4)+'px';
  };
  rule('upper',g.top,g.x);rule('lower',g.base,g.groundX);
  const b=el('bracket');b.style.left=x+'px';b.style.top=g.top+'px';b.style.height=Math.max(1,g.base-g.top)+'px';
  // Pick the smallest 1/2/5 division whose ticks remain legible at this zoom.
  const minMeters=9/g.pixelsPerMeter;
  const decade=10**Math.floor(Math.log10(minMeters));
  const step=([1,2,5,10].find(n=>n*decade>=minMeters) ?? 10)*decade;
  b.style.setProperty('--tick',step*g.pixelsPerMeter+'px');
  el('division').textContent='1目盛 '+(step>=1?step+' m':Math.round(step*1000)+' mm');
  el('scale').style.left=x+7+'px';el('scale').style.top=g.top-22+'px';el('scale').textContent=label;
  el('zero').style.left=x+7+'px';el('zero').style.top=g.base+1+'px';
}
function render(now:number) {
  if(!run) { if(dirty) world.intro(0); return false; }
  const stop=run.stop;
  if(stop) {
    if(frozenAt===null) {
      frozenAt=now;wind.silence();
      if(probe && !probeDone) {probe.summary('停止 '+(stop.distance*1000).toFixed(1)+' mm');probeDone=true;}
      view('freeze','停止');world.fall(stop.distance,true);
      return true;
    }
    save();
    const elapsed=(now-frozenAt)/1000;
    const lookback=Math.min(1,stop.time), duration=lookback*4;
    if(stop.near && elapsed<duration+.52) {
      view('replay','スロー再生','停止直前　× 0.25');
      const d=elapsed>=duration?stop.distance:distanceAt(run.height,stop.time-lookback+elapsed/4);
      world.fall(d,true);
      const w=world.width,h=world.heightPx,k=Math.min(1,Math.max(0,(elapsed-duration)/.52));
      const inset:Rect={x:(w*.61-9)*(1-k),y:Math.max(52,h*.10)*(1-k),w:w*(.37+.63*k),h:h*(.29+.71*k)};
      world.measure(d,inset);
      const o=el('inset').style;o.left=inset.x+'px';o.top=inset.y+'px';o.width=inset.w+'px';o.height=inset.h+'px';
      return true;
    }
    if(el('result').hidden) showResult(true);
    view('measure','距離測定');
    drawGuides(world.measure(stop.distance,rect()),recordText(stop.mm));
    return false;
  }
  if(now<run.release) {
    view('intro','20F ／ 屋上','手すりをつかんで…');
    world.intro((now-run.release+introMs)/introMs);return true;
  }
  const elapsed=(now-run.release)/1000;
  const sinceImpact=(now-run.impact)/1000;
  // Keep every fall frame and the first frame after contact, whichever view it is.
  if(sinceImpact<0 || (shown.at(-1) ?? -Infinity)<run.impact) shown.push(now);
  if(sinceImpact<0) {
    const distance=distanceAt(run.height,elapsed);
    view('fall','落下中',distance<stopFrom?copy[device].stop:stopFrom+' mを切ったら止められる');
    world.fall(distance,false);
    probe?.fallFrame(now,distance,run.impact);
    wind.level(.15+1.55*(1-distanceAt(run.height,elapsed)/run.height));
    return true;
  }
  // The first frame at or after contact is the lens on the road. Hold it so the
  // crash itself is seen, then cut to black and the bedroom.
  if(sinceImpact<contactHold) {
    view('contact','接地');wind.silence();
    if(probe && !probeDone) {probe.summary('激突');probeDone=true;}
    world.fall(0,false);el('black').style.opacity='0';
    return true;
  }
  const t=sinceImpact-contactHold;
  view('wake','寝室');
  if(t<.14) {el('black').style.opacity='1';return true;}
  world.wake(Math.max(0,Math.min(1,(t-.26)/(.34/3))));
  el('black').style.opacity=String(Math.max(0,1-(t-.14)/.12));
  if(t<.94) return true;
  if(el('result').hidden) showResult(false);
  return false;
}
function frame(real:number) {
  raf=0;
  if(clock.pausedAt!==null || document.hidden) return;
  world.syncSize();
  const animate=render(clock.at(real));dirty=false;
  if(animate) request();
}
function pause() {
  if(!run || clock.pausedAt!==null) return;
  clock.pause(performance.now());cancelAnimationFrame(raf);raf=0;
  wind.pause();pointers.clear();blockUntilUp=false;el('paused').hidden=false;
}
el('resume').addEventListener('click',()=>{
  clock.resume(performance.now());blockUntilUp=pointers.size>0;wind.unlock();
  el('paused').hidden=true;dirty=true;request();
});
document.addEventListener('visibilitychange',()=>{if(document.hidden) pause();else request();});
window.addEventListener('pagehide',()=>{if(run?.stop) save();pause();});
window.addEventListener('pageshow',request);
window.addEventListener('blur',pause);
document.addEventListener('pointerdown',e=>{
  const hadPointer=pointers.size>0;
  pointers.add(e.pointerId);
  if(!run || (e.target instanceof Element && e.target.closest('button')) ||
      clock.pausedAt!==null || blockUntilUp || hadPointer || !e.isPrimary || e.button!==0) return;
  stop(e.timeStamp);
});
// On a PC the Space key is a second way to make the same single stop.
document.addEventListener('keydown',e=>{
  // While paused, Space belongs to the focused button (the resume button).
  if(device!=='pc' || e.code!=='Space' || !run || run.stop || !el('result').hidden || clock.pausedAt!==null) return;
  e.preventDefault();
  if(e.repeat) return;
  stop(e.timeStamp);
});
function stop(stamp:number) {
  if(!run) return;
  const time=eventTime(stamp,performance.timeOrigin);
  if(time<clock.resumedAt) return;
  const at=clock.at(time);
  // Before the release the press is refused by the run. After it, judge the
  // frame on screen; until the first fall frame that is the release itself.
  if(run.press(at<run.release?at:onScreen(at) ?? run.release)) {
    wind.silence(); el('black').style.opacity='0';el('result').hidden=true;
    dirty=true;request();
  }
}
function up(e:PointerEvent) {pointers.delete(e.pointerId);if(!pointers.size) blockUntilUp=false;}
window.addEventListener('pointerup',up);window.addEventListener('pointercancel',up);
document.addEventListener('contextmenu',e=>e.preventDefault());
start.addEventListener('click',begin);el('again').addEventListener('click',begin);
el('sound').addEventListener('click',()=>{
  wind.enabled=!wind.enabled;
  if(!wind.enabled) wind.silence();else wind.unlock();
  el('sound').textContent=wind.enabled?'音あり':'消音';
  el('sound').setAttribute('aria-pressed',String(wind.enabled));
  el('sound').setAttribute('aria-label',wind.enabled?'音を切る':'音を出す');
});
window.addEventListener('resize',()=>{if(ready) {world.resize();dirty=true;request();}});
function loadFailed() {
  ready=false;failedLoad=true;cancelAnimationFrame(raf);raf=0;wind.silence();
  el('home').hidden=false;el('result').hidden=true;el('paused').hidden=true;
  el('guides').hidden=true;el('black').style.opacity='0';view('loading','準備中');
  el('issue').textContent='街と人物を表示できませんでした。通信と3D表示を確認して、再読み込みしてください。';
  start.disabled=false;start.textContent='再読み込み';
}
async function prepare() {
  try {
    world=new World(canvas,device);
    canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();loadFailed();});
    await world.load();if(failedLoad) return;
    ready=true;view('home','20F ／ 屋上');start.disabled=false;start.textContent='はじめる';
  } catch(e) {console.error(e);loadFailed();}
}
void prepare();
