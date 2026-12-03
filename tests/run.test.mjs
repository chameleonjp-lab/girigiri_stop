import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Run, Clock, Approach, gravity, score, keepBest, eventTime } from '../src/run.ts';

test('0, 0.01, 37, 500, 500.01 mm', () => {
  for (const [mm, expected, near] of [[.01,1,true],[37,37,true],[500,500,true],[500.01,501,false]]) {
    const s = score(mm / 1000, 3);
    assert.equal(s.mm, expected); assert.equal(s.near, near);
  }
  assert.equal(score(0, 3), null);
});
for (const fps of [30, 60, 120]) test('all 301 distance bins are presented at '+fps+' fps', () => {
  const r = new Run(64.00807753603583, 500), dt = 1000/fps, bins = new Set();
  let previous = Infinity;
  for (let t=r.release; r.contactSeen===null; t+=dt) {
    r.frame(t);
    if (r.distance > .3) continue;
    assert.ok(previous >= r.distance);
    if (Number.isFinite(previous)) assert.ok(previous-r.distance <= .001);
    bins.add(Math.ceil(r.distance*1000));
    previous=r.distance;
  }
  assert.equal(bins.size,301);
  assert.equal(r.press(r.contactSeen),null);
  r.frame(r.contactSeen+181);
  assert.equal(r.failed,true);
});

test('free fall, smooth transition and a monotone inverse down to contact', () => {
  const path=new Approach(64);
  for(const mm of [64000,2001,2000,1999,500.01,500,301,300,299,37,11.55,1,.01,0]) {
    const t=path.timeAtDistance(mm/1000);
    assert.ok(Math.abs(path.distance(t)*1000-mm)<1e-8);
  }
  for(const t of [path.entryTime,path.closeTime,path.timeAtDistance(.01155)]) {
    const before=path.distance(t-.001)-path.distance(t);
    const after=path.distance(t)-path.distance(t+.001);
    assert.ok(Math.abs(after/before-1)<.0002);
  }
  assert.equal(path.distance(2000),64-gravity*2);
});
test('background time and duplicate pause or resume', () => {
  const c = new Clock(); c.pause(125); c.pause(180); assert.equal(c.at(6000),125);
  c.resume(6125); c.resume(6250); assert.equal(c.at(6200),200);
  assert.equal(eventTime(1900000000009,1900000000000),9);
});
test('best survives worse, tied and malformed records', () => {
  let value='-5', writes=0; const s={getItem:()=>value,setItem:(_,v)=>{value=v; writes++;}};
  assert.equal(keepBest(45,s),45); assert.equal(keepBest(45,s),45);
  assert.equal(keepBest(99,s),45); assert.equal(keepBest(1,s),1); assert.equal(writes,2);
});
test('a sub-nanometre above 500 mm is a distant stop before rounding', () => {
  const s = score(.5000000000004, 2);
  assert.equal(s.near, false); assert.equal(s.mm, 501);
  const run = new Run(64.00807753603583, 86400000 * 4);
  const exact = run.release + run.approach.timeAtDistance(.5);
  assert.equal(run.press(exact).mm, 500);
});
test('a stall at 300 mm advances once, and delayed input uses its original interval', () => {
  const r=new Run(64,1000);
  let wall=r.release+10000;
  r.frame(wall);
  assert.equal(r.distance,.300);
  r.frame(wall+=5000);
  assert.ok(r.distance>.299 && r.distance<.2991);
  while(r.distance>.001) r.frame(wall+=16);
  const tapped=wall-4;
  const replay=r.replayDistance((tapped-r.release)/1000);
  while(r.contactSeen===null) r.frame(wall+=16);
  r.frame(wall+750,true);
  assert.equal(r.failed,false);
  assert.equal(r.press(tapped)?.distance,replay);
  assert.equal(r.press(tapped),null);
  r.frame(wall+1000);
  assert.equal(r.failed,false);
});

test('a press on the last positive picture during a stall also wins after delayed delivery', () => {
  for(const delayed of [false,true]) {
    const r=new Run(64,1000);
    let wall=r.release+Math.ceil(r.approach.closeTime);
    r.frame(wall);
    while(r.distance>.000025) r.frame(wall+=10);
    const gap=r.distance;
    if(delayed) r.frame(wall+350);
    assert.equal(r.press(wall+330)?.distance,gap);
    assert.equal(r.stop.mm,1);
  }
});

test('irregular frames and a background pause keep all score bins in order', () => {
  const clock=new Clock(), r=new Run(64.008077536,750), bins=new Set();
  const deltas=[9,42,8,16,170,26,15,17];
  let real=r.release+r.approach.entryTime, i=0, paused=false, prev=Infinity;
  while(r.contactSeen===null) {
    if(!paused && r.distance<.2) {
      paused=true;clock.pause(real);
      const gap=r.replayDistance((clock.at(real)-r.release)/1000);
      real+=48000;
      assert.equal(r.replayDistance((clock.at(real)-r.release)/1000),gap);
      clock.resume(real);
    }
    r.frame(clock.at(real));
    if(r.distance<=.3) {
      if(Number.isFinite(prev)) assert.ok(prev-r.distance<=.001 && prev>=r.distance);
      prev=r.distance;bins.add(Math.ceil(r.distance*1000));
    }
    real+=deltas[i++%deltas.length];
  }
  assert.equal(bins.size,301);
});
