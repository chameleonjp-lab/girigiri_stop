// The page is tuned for the way the player stops the fall. A mouse or trackpad
// that can hover is treated as a PC; a finger (phone, tablet) as a smartphone.
// Records are shared: the best is the same whichever device set it.
export type Device = 'pc' | 'mobile';
const query = '(hover: hover) and (pointer: fine)';

export function detectDevice(): Device {
  return typeof matchMedia === 'function' && matchMedia(query).matches ? 'pc' : 'mobile';
}

export const copy = {
  pc: { home: '残り30 mを切ったら、地面に触れる直前に<strong>一度だけクリック</strong>（スペースキーでも可）。', stop: 'クリック／スペースキーで止める' },
  mobile: { home: '残り30 mを切ったら、地面に触れる直前に<strong>一度だけタップ。</strong>', stop: 'タップで止める' },
} as const;

// The Space key also stops the fall on a PC (main.ts).
// A PC usually has room for a sharper picture; a phone keeps battery and heat down.
export const pixelRatioLimit = { pc: 2, mobile: 1.5 } as const;
