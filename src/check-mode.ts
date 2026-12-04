// Check mode (open the page with ?check): fall from 10 m without the roof scene,
// print every drawn frame's number and distance, and overlay one picture on the
// frame expected to be the last one before contact. Record the iPhone screen
// and step through it frame by frame to see what actually reached the display.
const params = new URLSearchParams(location.search);
export const checkMode = params.has('check');
// ?check&h=20 changes the height (1–60 m). The default is 10 m.
export const checkHeight = Math.min(60, Math.max(1, Number(params.get('h')) || 10));

// A plain, high-contrast picture that cannot be mistaken for the road.
const picture = 'data:image/svg+xml,' + encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
  <rect width="200" height="200" rx="24" fill="#ff2d6f"/>
  <circle cx="100" cy="88" r="52" fill="#ffe14d"/>
  <circle cx="82" cy="78" r="7" fill="#222"/><circle cx="118" cy="78" r="7" fill="#222"/>
  <path d="M72 102 q28 28 56 0" stroke="#222" stroke-width="7" fill="none" stroke-linecap="round"/>
  <text x="100" y="178" font-size="30" font-weight="900" text-anchor="middle" fill="#fff" font-family="sans-serif">LAST</text></svg>`);

type Frame = { n: number; time: number; mm: number };
export class CheckProbe {
  private readonly label: HTMLElement;
  private readonly marker: HTMLImageElement;
  private frames: Frame[] = [];
  constructor() {
    this.label = document.createElement('div');
    this.label.id = 'probe';
    this.marker = document.createElement('img');
    this.marker.id = 'marker';
    this.marker.alt = '';
    this.marker.src = picture;
    this.marker.hidden = true;
    document.querySelector('main')!.append(this.marker, this.label);
    this.label.textContent = '確認モード　地面まで ' + checkHeight + ' m から落下';
  }
  reset() {
    this.frames = [];
    this.marker.hidden = true;
  }
  // The shortest recent gap between frames is the screen's refresh interval.
  private refresh() {
    let gap = Infinity;
    for (let i = Math.max(1, this.frames.length - 4); i < this.frames.length; i++)
      gap = Math.min(gap, this.frames[i].time - this.frames[i - 1].time);
    return Number.isFinite(gap) && gap > 0 ? gap : 1000 / 60;
  }
  fallFrame(time: number, distance: number, impact: number) {
    const frame = { n: this.frames.length + 1, time, mm: distance * 1000 };
    this.frames.push(frame);
    // The next frame is expected at time + refresh. If that is already past
    // contact, this is the last picture of the road before the crash.
    const last = this.frames.length > 1 && time + this.refresh() > impact;
    this.marker.hidden = !last;
    this.label.textContent = `#${frame.n}　${frame.mm.toFixed(1)} mm${last ? '　← 最後の1枚（予想）' : ''}`;
  }
  // After the stop or the crash: the last frames drawn and the refresh rate.
  summary(ending: string) {
    this.marker.hidden = true;
    const gaps = this.frames.slice(1).map((f, i) => f.time - this.frames[i].time).sort((a, b) => a - b);
    const median = gaps.length ? gaps[Math.floor(gaps.length / 2)] : 0;
    const tail = this.frames.slice(-6).map(f => `#${f.n} ${f.mm.toFixed(1)} mm`).join(' / ');
    this.label.textContent = `${ending}　最後に描いたコマ：${tail}　（1秒に約${median ? Math.round(1000 / median) : '?'}回）`;
  }
}
