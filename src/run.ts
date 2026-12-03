export const gravity = 9.80665;
export const introMs = 1800;
export const contactDelayMs = 180;
export const bestKey = 'ato-nanmiri.best.mm.v1';

export function distanceAt(height: number, seconds: number) {
  return Math.max(0, height - gravity * seconds * seconds / 2);
}
export type Stop = Readonly<{ time: number; distance: number; mm: number; near: boolean }>;

export function score(distance: number, time: number): Stop | null {
  if (!(distance > 0)) return null;
  const raw = distance * 1000;
  // Inverting the free-fall equation can put an integer boundary a few ULPs high.
  const nearest = Math.round(raw);
  const stable = Math.abs(raw - nearest) < 1e-9 && nearest > 0 ? nearest : raw;
  return Object.freeze({ time, distance, mm: Math.ceil(stable), near: stable <= 500 });
}

export class Run {
  readonly release: number;
  readonly impact: number;
  readonly height: number;
  stop: Stop | null = null;
  contactSeen: number | null = null;
  failed = false;
  constructor(height: number, start: number) {
    this.height = height;
    this.release = start + introMs;
    this.impact = this.release + 1000 * Math.sqrt(2 * height / gravity);
  }
  press(time: number) {
    if (this.stop || time < this.release || time >= this.impact) return null;
    const seconds = (time - this.release) / 1000;
    this.stop = score(distanceAt(this.height, seconds), seconds);
    if (this.stop) this.failed = false;
    return this.stop;
  }
  frame(now: number) {
    if (this.stop || now < this.impact || this.failed) return;
    this.contactSeen ??= now;
    // Let queued input with a pre-contact timestamp settle before starting the dream.
    this.failed = now - this.contactSeen >= contactDelayMs;
  }
}

export class Clock {
  offset = 0;
  pausedAt: number | null = null;
  resumedAt = -Infinity;
  at(real: number) { return (this.pausedAt ?? real) - this.offset; }
  pause(real: number) { this.pausedAt ??= real; }
  resume(real: number) {
    if (this.pausedAt === null) return;
    this.offset += real - this.pausedAt;
    this.pausedAt = null;
    this.resumedAt = real;
  }
}

export function eventTime(stamp: number, origin: number) {
  return stamp > 1e12 ? stamp - origin : stamp;
}

export function readBest(storage: Pick<Storage,'getItem'>) {
  const text = storage.getItem(bestKey);
  if (!text || !/^[1-9]\d*$/.test(text)) return null;
  const n = Number(text);
  return Number.isSafeInteger(n) ? n : null;
}

export function keepBest(mm: number, storage: Pick<Storage,'getItem'|'setItem'>) {
  const old = readBest(storage);
  if (old !== null && old <= mm) return old;
  storage.setItem(bestKey, String(mm));
  return mm;
}
