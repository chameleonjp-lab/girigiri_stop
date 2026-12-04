export const gravity = 9.80665;
export const introMs = 1800;
// Seconds the frame of the forehead lens on the road stays before the cut.
export const contactHold = .3;
// Taps are refused until the frame on screen is closer than this (metres).
export const stopFrom = 30;
export const bestKey = 'ato-nanmiri.best.mm.v1';

export function distanceAt(height: number, seconds: number) {
  return Math.max(0, height - gravity * seconds * seconds / 2);
}
export type Stop = Readonly<{ time: number; distance: number; mm: number; near: boolean }>;

export function score(distance: number, time: number): Stop | null {
  if (!(distance > 0)) return null;
  const raw = distance * 1000;
  const nearest = Math.round(raw);
  const mm = distance === nearest / 1000 ? nearest : Math.ceil(raw);
  return Object.freeze({ time, distance, mm, near: distance <= .5 });
}

// The record is kept in whole mm. It is shown in m from 1 m (to the cm), in cm
// from 10 cm, and in mm below that. A digit that does not fit is dropped.
export function formatRecord(mm: number) {
  if (mm >= 1000) return { value: (Math.floor(mm / 10) / 100).toFixed(2), unit: 'm' };
  if (mm >= 100) return { value: String(Math.floor(mm / 10)), unit: 'cm' };
  return { value: String(mm), unit: 'mm' };
}
export function recordText(mm: number) {
  const { value, unit } = formatRecord(mm);
  return value + ' ' + unit;
}

export class Run {
  readonly release: number;
  readonly impact: number;
  readonly height: number;
  stop: Stop | null = null;

  constructor(height: number, start: number) {
    this.height = height;
    this.release = start + introMs;
    this.impact = this.release + 1000 * Math.sqrt(2 * height / gravity);
  }

  press(wall: number) {
    if (this.stop || !Number.isFinite(wall) || wall < this.release || wall >= this.impact) return null;
    const seconds = (wall - this.release) / 1000;
    let distance = distanceAt(this.height, seconds);
    // At the exact timestamp for an integer mm, subtracting the page clock can
    // otherwise move the result by one ulp and round it to the next score.
    const mm = Math.round(distance * 1000);
    if (mm > 0 && mm / 1000 <= this.height &&
        wall === this.release + 1000 * Math.sqrt(2 * (this.height - mm / 1000) / gravity)) {
      distance = mm / 1000;
    }
    // Too early: the tap is refused and the player can still stop later.
    if (distance >= stopFrom) return null;
    this.stop = score(distance, seconds);
    return this.stop;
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
