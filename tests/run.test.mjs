import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Run, Clock, gravity, score, keepBest, eventTime } from '../src/run.ts';

test('0, 0.01, 37, 500, 500.01 mm', () => {
  for (const [mm, expected, near] of [[.01,1,true],[37,37,true],[500,500,true],[500.01,501,false]]) {
    const s = score(mm / 1000, 3);
    assert.equal(s.mm, expected); assert.equal(s.near, near);
  }
  assert.equal(score(0, 3), null);
});
for (const fps of [30, 60, 120]) test('event time wins at '+fps+' fps', () => {
  for (const mm of [.01,37,500,500.01,64000]) {
    const r = new Run(64, 500);
    const t = r.release + Math.sqrt(2 * (64-mm/1000) / gravity) * 1000;
    assert.equal(r.press(r.release-1), null);
    r.frame(Math.ceil(t/(1000/fps))*1000/fps);
    const s = r.press(t);
    assert.equal(s?.mm, Math.ceil(mm)); assert.equal(s.near, mm<=500);
    assert.equal(r.press(t), null); r.frame(r.impact+5000); assert.equal(r.failed,false);
  }
  const miss = new Run(64, 0);
  assert.equal(miss.press(miss.impact),null); assert.equal(miss.press(miss.impact+.01),null);
  miss.frame(miss.impact+100); assert.equal(miss.failed,false);
  miss.frame(miss.impact+301); assert.equal(miss.failed,true);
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
  const exact = run.release + 1000 * Math.sqrt(2*(run.height-.5)/gravity);
  assert.equal(run.press(exact).mm, 500);
});
test('a queued press still wins after a stalled contact frame', () => {
  const r = new Run(64,1000);
  r.frame(r.impact+16);
  r.frame(r.impact+750,true);
  assert.equal(r.failed,false);
  assert.equal(r.press(r.impact-.001).mm,1);
  r.frame(r.impact+1000);
  assert.equal(r.failed,false);
});
