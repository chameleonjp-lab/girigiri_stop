import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Run, Clock, distanceAt, gravity, score, keepBest, eventTime, formatRecord, recordText } from '../src/run.ts';

test('0, 0.01, 37, 500, 500.01 mm', () => {
  for (const [mm, expected, near] of [[.01,1,true],[37,37,true],[500,500,true],[500.01,501,false]]) {
    const s = score(mm / 1000, 3);
    assert.equal(s.mm, expected); assert.equal(s.near, near);
  }
  assert.equal(score(0, 3), null);
  assert.equal(score(2.007,3).mm,2007);
  assert.equal(score(2.007000000001,3).mm,2008);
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
  const exact = run.release + 1000*Math.sqrt(2*(run.height-.5)/gravity);
  assert.equal(run.press(exact).mm, 500);
});

test('physical course time and the final 300 mm', () => {
  const r=new Run(64.00807753603583,1000);
  const duration=(r.impact-r.release)/1000;
  assert.ok(Math.abs(duration-3.613034)<1e-6);
  const last300=duration-Math.sqrt(2*(r.height-.3)/gravity);
  assert.ok(Math.abs(last300-.008477)<1e-6);
  for(const tick of [1/30,1/60,1/120]) {
    for(let t=0;t<duration;t+=tick) assert.ok(Math.abs(distanceAt(r.height,t)-(r.height-gravity*t*t/2))<1e-12);
    assert.equal(distanceAt(r.height,duration+tick),0);
  }
});

test('input can resolve every score from 1 to 300 mm between rendered frames', () => {
  for(let mm=1;mm<=300;mm++) {
    const r=new Run(64.00807753603583,86400000*4);
    const time=r.release+1000*Math.sqrt(2*(r.height-mm/1000)/gravity);
    assert.equal(r.press(time)?.mm,mm);
    assert.equal(r.press(time),null);
  }
});

test('contact uses the physical instant, including an input delivered after a stall', () => {
  for(const start of [0,86400000*4]) {
    const r=new Run(64,start);
    assert.equal(r.press(r.release-.01),null);
    assert.equal(r.press(r.impact),null);
    assert.equal(r.press(r.impact+350),null);
    assert.equal(r.press(r.impact-.01)?.mm,1);
  }
});

test('taps are refused until the frame is closer than 30 m', () => {
  const r=new Run(64.00807753603583,1000);
  const at=m=>r.release+1000*Math.sqrt(2*(r.height-m)/gravity);
  assert.equal(r.press(at(40)),null);
  assert.equal(r.press(at(30)),null,'exactly 30 m is not yet below 30 m');
  assert.equal(r.stop,null,'a refused tap is not used up');
  assert.equal(r.press(at(29.999))?.mm,29999);
});

test('records in m from 1 m, cm from 10 cm, mm below', () => {
  for(const [mm,text] of [[1,'1 mm'],[37,'37 mm'],[99,'99 mm'],[100,'10 cm'],[127,'12 cm'],[999,'99 cm'],
      [1000,'1.00 m'],[1019,'1.01 m'],[3470,'3.47 m'],[29999,'29.99 m']]) {
    assert.equal(recordText(mm),text,String(mm));
  }
  assert.deepEqual(formatRecord(500),{value:'50',unit:'cm'});
});
