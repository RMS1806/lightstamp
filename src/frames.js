// Shrinks video frames to a 32 x 18 grid of average colours in linear light.
import { COLS, ROWS } from './decode.js';
import { toLinear } from './code.js';

const LUT = Float32Array.from({ length: 256 }, (_, i) => toLinear(i / 255));
const S = 4; // pixels per block side
export function gridReader() {
  const c = Object.assign(document.createElement('canvas'), { width: COLS * S, height: ROWS * S });
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  return (source) => {
    g.drawImage(source, 0, 0, c.width, c.height);
    const { data } = g.getImageData(0, 0, c.width, c.height);
    const rgb = new Float32Array(COLS * ROWS * 3);
    for (let p = 0; p < c.width * c.height; p++) {
      const k = Math.floor(Math.floor(p / c.width) / S) * COLS + Math.floor((p % c.width) / S);
      for (let i = 0; i < 3; i++) rgb[k * 3 + i] += LUT[data[p * 4 + i]] / (S * S);
    }
    return rgb;
  };
}

export const MAX_SECONDS = 180;
export async function readVideo(url, onProgress) {
  const video = Object.assign(document.createElement('video'), { src: url, muted: true, playsInline: true, preload: 'auto' });
  await new Promise((ok, no) => {
    video.onloadeddata = ok;
    video.onerror = () => no(new Error('This browser cannot open that video. Try an MP4 or WebM file.'));
  });
  const grid = gridReader();
  const frames = [];
  video.playbackRate = 3;
  try { await new Promise((ok, no) => {
    // A hidden tab stops delivering frames, so give up only after a long silence.
    let watchdog;
    const alive = () => { clearTimeout(watchdog); watchdog = setTimeout(() => no(new Error('Reading stopped. Keep this tab in front and try again.')), 20000); };
    const step = (_, { mediaTime }) => {
      alive();
      if (frames.length && mediaTime - frames.at(-1).t > 1) { clearTimeout(watchdog); return no(new Error('Part of the video was skipped while reading. Keep this tab in front and try again.')); }
      if (!frames.length || mediaTime > frames.at(-1).t) frames.push({ t: mediaTime, rgb: grid(video) });
      onProgress?.(Number.isFinite(video.duration) ? mediaTime / video.duration : 0);
      if (mediaTime > MAX_SECONDS) { clearTimeout(watchdog); ok(); } else video.requestVideoFrameCallback(step);
    };
    video.requestVideoFrameCallback(step);
    video.onended = () => { clearTimeout(watchdog); ok(); };
    alive();
    video.play().catch(no);
  }); } finally {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
  if (frames.length < 24 || frames.at(-1).t - frames[0].t < 5) throw new Error('That clip is too short to read. It needs at least 5 seconds.');
  return frames;
}
