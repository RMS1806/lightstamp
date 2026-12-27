// Draws the code as a strip of colour: left light on top, right light below.
import { colorOf, css, lightAt, PERIOD, CHIPS } from './code.js';

export const STEP = PERIOD / CHIPS;
export function fit(canvas) {
  const d = Math.min(2, devicePixelRatio);
  const w = Math.round(canvas.clientWidth * d);
  const h = Math.round(canvas.clientHeight * d);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const g = canvas.getContext('2d');
  g.setTransform(d, 0, 0, d, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w: canvas.clientWidth, h: canvas.clientHeight };
}
export function cell(g, x, y, w, h, l) {
  if (!l) return;
  g.fillStyle = css(colorOf(l[0], l[1]));
  g.fillRect(x, y, w + 0.6, h / 2);
  g.fillStyle = css(colorOf(l[2], l[3]));
  g.fillRect(x, y + h / 2, w + 0.6, h / 2);
}
export function liveTape(canvas, now, rounds, seconds = 36) {
  const { g, w, h } = fit(canvas);
  const px = w / seconds;
  for (let k = Math.floor((now - seconds) / STEP); k * STEP < now; k++) {
    const x = (k * STEP - now + seconds) * px;
    cell(g, x, 0, Math.min(STEP * px, w - x), h, lightAt((k + 0.7) * STEP, rounds));
  }
}
