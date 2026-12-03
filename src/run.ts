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
  return Object.freeze({ time, distance, mm: Math.ceil(raw), near: distance <= .5 });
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
    let distance = distanceAt(this.height, seconds);
    // Compare in the same timestamp domain at an exact integer-mm boundary.
    // Subtracting a long-running page clock can otherwise shift 500 mm to 501 mm.
    const closest = Math.round(distance * 1000);
    if (Math.abs(distance * 1000 - closest) < 1e-5 && closest / 1000 <= this.height) {
      const boundary = this.release + 1000 * Math.sqrt(2 * (this.height - closest / 1000) / gravity);
      if (time === boundary) distance = closest / 1000;
    }
    this.stop = score(distance, seconds);
    if (this.stop) this.failed = false;
    return this.stop;
  }
  frame(now: number, queuedInput = false) {
    if (this.stop || now < this.impact || this.failed) return;
    this.contactSeen ??= now;
    // Let queued input with a pre-contact timestamp settle before starting the dream.
    this.failed = !queuedInput && now - this.contactSeen >= contactDelayMs;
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
