// Imported only by the browser test server. Never included by the release entry.
import { World } from '../src/scene';
import * as THREE from 'three';

const load = World.prototype.load;
World.prototype.load = async function () {
  await load.call(this);
  window.model = this;
  window.THREE = THREE;
};

let now = 1000;
let seq = 0;
let callbacks = new Map();
Object.defineProperty(performance, 'now', { value: () => now });
window.requestAnimationFrame = callback => { callbacks.set(++seq,callback); return seq; };
window.cancelAnimationFrame = id => callbacks.delete(id);
window.step = next => {
  if (next < now) throw Error('Clock must advance');
  now=next;
  const pending=callbacks;callbacks=new Map();
  pending.forEach(callback=>callback(now));
};
window.press = (time, type='pointerdown', options={}) => {
  const e = new PointerEvent(type,{bubbles:true,pointerType:'touch',pointerId:11,isPrimary:true,button:0,...options});
  Object.defineProperty(e, 'timeStamp', {value:time});
  document.querySelector('canvas').dispatchEvent(e);
};
window.key = (time, type='keydown', options={}) => {
  const e = new KeyboardEvent(type,{bubbles:true,cancelable:true,code:'Space',key:' ',...options});
  Object.defineProperty(e, 'timeStamp', {value:time});
  document.body.dispatchEvent(e);
  return e.defaultPrevented;
};
await import('../src/main');
