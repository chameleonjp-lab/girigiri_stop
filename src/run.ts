export const gravity = 9.80665;
export const introMs = 1800;
export const contactDelayMs = 180;
export const bestKey = 'ato-nanmiri.best.mm.v1';

export function distanceAt(height: number, seconds: number) {
  return Math.max(0, height - gravity * seconds * seconds / 2);
}
// Elapsed presentation time in milliseconds. The road and scoring use metres.
const closeGap = .300;
// At 60 Hz this is about .98 mm per frame. The small margin also keeps
// floating-point rounding from skipping an integer score bin.
const closeSpeed = .001 / 17; // one millimetre in 17 ms of presentation
const microScale = .012;
const contactClearance = .00045;
const maxStepMs = 1000 / 60;

export class Approach {
  readonly entryTime: number;
  readonly closeTime: number;
  readonly endTime: number;
  private readonly entryGap = 2;
  private readonly entrySpeed: number;
  private readonly microTime: number;

  readonly height: number;

  constructor(height: number) {
    this.height = height;
    this.entryTime = 1000 * Math.sqrt(2 * (height - this.entryGap) / gravity);
    this.entrySpeed = gravity * this.entryTime / 1e6;
    const averageSpeed = closeSpeed + (this.entrySpeed - closeSpeed) / 4;
    this.closeTime = this.entryTime + (this.entryGap - closeGap) / averageSpeed;
    this.microTime = this.closeTime + (closeGap - microScale + contactClearance) / closeSpeed;
    this.endTime = this.microTime + microScale / closeSpeed * Math.log(microScale / contactClearance);
  }

  distance(elapsed: number) {
    if (elapsed >= this.endTime) return 0;
    if (elapsed < this.entryTime) return distanceAt(this.height, Math.max(0, elapsed) / 1000);
    if (elapsed < this.closeTime) {
      const duration = this.closeTime - this.entryTime;
      const left = (this.closeTime - elapsed) / duration;
      return closeGap + duration * (closeSpeed * left + (this.entrySpeed - closeSpeed) * left ** 4 / 4);
    }
    if (elapsed < this.microTime) return closeGap - (elapsed - this.closeTime) * closeSpeed;
    return microScale * Math.exp(-(elapsed - this.microTime) * closeSpeed / microScale) - contactClearance;
  }

  // Inverse used only to disambiguate a press exactly on an integer-mm boundary.
  timeAtDistance(gap: number) {
    if (gap >= this.entryGap) return 1000 * Math.sqrt(2 * (this.height - gap) / gravity);
    if (gap <= 0) return this.endTime;
    if (gap <= microScale - contactClearance)
      return this.microTime + microScale / closeSpeed * Math.log(microScale / (gap + contactClearance));
    if (gap <= closeGap) return this.closeTime + (closeGap - gap) / closeSpeed;
    let lo = this.entryTime, hi = this.closeTime;
    for (let i = 0; i < 52; i++) {
      const mid = (lo + hi) / 2;
      if (this.distance(mid) > gap) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }
}

type Sample = { wall: number; elapsed: number };

export type Stop = Readonly<{ time: number; distance: number; mm: number; near: boolean }>;

export function score(distance: number, time: number): Stop | null {
  if (!(distance > 0)) return null;
  const raw = distance * 1000;
  return Object.freeze({ time, distance, mm: Math.ceil(raw), near: distance <= .5 });
}

export class Run {
  readonly release: number;
  readonly approach: Approach;
  private readonly samples: Sample[];
  distance: number;
  stop: Stop | null = null;
  contactSeen: number | null = null;
  failed = false;

  readonly height: number;

  constructor(height: number, start: number) {
    this.height = height;
    this.release = start + introMs;
    this.approach = new Approach(height);
    this.distance = height;
    this.samples = [{wall: this.release, elapsed: 0}];
  }

  private sampleAt(wall: number) {
    let lo = 0, hi = this.samples.length;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (this.samples[mid].wall <= wall) lo = mid;
      else hi = mid;
    }
    return this.samples[lo];
  }

  private advance(from: Sample, wall: number) {
    const delta = Math.max(0, wall - from.wall);
    if (from.elapsed < this.approach.closeTime)
      return Math.min(this.approach.closeTime, from.elapsed + delta);
    return Math.min(this.approach.endTime, from.elapsed + Math.min(delta, maxStepMs));
  }

  private displayedGap(from: Sample, wall: number) {
    // Keep the final, positive frame tappable until a frame actually presents zero.
    // A slow renderer can leave that same image on screen much longer than one refresh.
    if (from.elapsed < this.approach.endTime && from.elapsed + maxStepMs >= this.approach.endTime)
      return this.approach.distance(from.elapsed);
    return this.approach.distance(this.advance(from,wall));
  }

  replayDistance(seconds: number) {
    const wall = this.release + seconds * 1000;
    return this.displayedGap(this.sampleAt(wall), wall);
  }

  press(wall: number) {
    if (this.stop || wall < this.release) return null;
    const from = this.sampleAt(wall);
    let distance = this.displayedGap(from,wall);
    const closest = Math.round(distance * 1000);
    if (closest > 0 && Math.abs(distance * 1000 - closest) < 1e-5 && closest / 1000 <= this.height) {
      const boundary = this.approach.timeAtDistance(closest / 1000);
      if (wall === from.wall + (boundary - from.elapsed)) distance = closest / 1000;
    }
    this.stop = score(distance, (wall - this.release) / 1000);
    if (this.stop) this.failed = false;
    return this.stop;
  }

  frame(wall: number, queuedInput = false) {
    if (this.stop || wall < this.release || this.failed) return;
    if (this.contactSeen === null) {
      const last = this.samples[this.samples.length - 1];
      if (wall <= last.wall) return;
      const elapsed = this.advance(last, wall);
      this.samples.push({wall, elapsed});
      this.distance = this.approach.distance(elapsed);
      if (this.distance > 0) return;
      this.contactSeen = wall;
    }
    this.failed = !queuedInput && wall - this.contactSeen >= contactDelayMs;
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
