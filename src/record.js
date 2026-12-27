// Turns the screen into the light source and records what the camera sees.
import { colorOf, css } from './code.js';
import { strength } from './decode.js';
import { gridReader } from './frames.js';
import { chips, lightNow, now } from './beacon.js';
import { createHead } from './head.js';
import { seal } from './seal.js';
import { open } from './bench.js';

const $ = (id) => document.getElementById(id);
const box = $('rec');
const cam = $('cam');
const MIN = 12; // seconds: enough light to read a time and still show a cut
const MAX = 120;
let stream; let stand; let frames = []; let recorder; let startedAt; let timer; let raf; let session = 0;

export function openRecorder() {
  $('setup').hidden = false;
  $('rolling').hidden = true;
  cam.hidden = true;
  $('recerror').textContent = '';
  box.showModal();
  const mine = ++session;
  const tick = () => {
    if (mine !== session) return;
    const rolling = !$('rolling').hidden;
    const l = rolling && lightNow();
    const [a, b] = l ? [colorOf(l[0], l[1]), colorOf(l[2], l[3])] : [colorOf(0, 0), colorOf(0, 0)];
    // The 3D head is the choice for people who cannot take flicker: light the head, never the screen.
    const calm = stand || !rolling;
    $('hl').style.background = css(calm ? colorOf(0, 0) : a);
    $('hr').style.background = css(calm ? colorOf(0, 0) : b);
    stand?.render(a, b, performance.now() / 1000);
    raf = requestAnimationFrame(tick);
  };
  tick();
}

async function ready(getStream) {
  const mine = session;
  $('usecam').disabled = $('usehead').disabled = true;
  try {
    const got = await getStream();
    if (mine !== session) { // closed while the camera was starting
      got.getTracks().forEach((t) => t.stop());
      stand?.dispose();
      stand = null;
      return;
    }
    stream = got;
    cam.srcObject = stream;
    cam.hidden = false;
    await cam.play();
    $('setup').hidden = true;
    $('rolling').hidden = false;
    $('go').textContent = 'Start recording';
    $('go').disabled = !lightNow(); // nothing to record until the beacon has light to give
    ($('go').disabled ? $('closerec') : $('go')).focus();
    $('prompt').textContent = stream.getAudioTracks().length || stand ? 'Say what you want on the record' : 'No microphone, so this clip will be silent';
    box.requestFullscreen?.().catch(() => {}); // more screen means more light
    frames = [];
    const grid = gridReader();
    let ticks = 0;
    timer = setInterval(() => {
      if (cam.readyState < 2) return;
      frames.push({ t: now(), rgb: grid(cam) });
      if (frames.length > 72) frames.shift();
      if (++ticks % 6 === 0) report();
    }, 1000 / 12);
  } catch (e) {
    $('recerror').textContent = e.name === 'NotAllowedError' ? 'The camera is blocked. Allow it in the address bar, or use the 3D head.'
      : e.name === 'NotFoundError' ? 'No camera found. Connect one, or use the 3D head.'
        : e.name === 'NotReadableError' ? 'Another app is using the camera. Close it and try again.' : e.message;
  } finally { $('usecam').disabled = $('usehead').disabled = false; }
}

function report() {
  if (recorder?.state === 'recording') {
    const s = now() - startedAt;
    $('prompt').textContent = s < MIN ? `Recording. ${Math.ceil(MIN - s)} more seconds needed` : `Recording, ${Math.floor(s)} seconds`;
    $('go').disabled = s < MIN;
    if (s > MAX) stop();
  }
  if (!recorder) $('go').disabled = !lightNow();
  if (frames.length < 48) return;
  if (!lightNow()) { $('metertext').textContent = 'Waiting for the beacon'; return; }
  const v = strength(frames, chips);
  $('meter').value = v;
  $('metertext').textContent = v > 0.5 ? 'Strong' : v > 0.3 ? 'Enough' : 'Too weak. Dim the room or move closer';
}

$('usecam').onclick = () => ready(async () => {
  const video = { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };
  try { return await navigator.mediaDevices.getUserMedia({ video, audio: true }); } catch {
    return navigator.mediaDevices.getUserMedia({ video }); // a camera without a microphone still works; a second refusal is about the camera
  }
});
$('usehead').onclick = () => ready(async () => {
  const c = Object.assign(document.createElement('canvas'), { width: 1280, height: 720 });
  stand = await createHead(c, { asCamera: true });
  return c.captureStream(30);
});

$('go').onclick = () => {
  if (recorder?.state === 'recording') return stop();
  const type = ['video/mp4;codecs=avc1.42E01F,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t));
  const parts = [];
  const mine = session;
  recorder = new MediaRecorder(stream, { mimeType: type, videoBitsPerSecond: 8e6 });
  recorder.ondataavailable = (e) => parts.push(e.data);
  recorder.onerror = () => { $('recerror').textContent = 'The recording stopped unexpectedly. Try again.'; };
  recorder.onstop = () => {
    if (mine !== session) return; // closed without finishing: drop it
    const kind = type.split(';')[0];
    const blob = new Blob(parts, { type: kind });
    const claim = startedAt;
    const wantSeal = $('autoseal').checked;
    close();
    $('verdict').scrollIntoView();
    $('source').textContent = 'This is the clip you just recorded. Tamper with it and see what happens.';
    open({ blob, claim, sealing: wantSeal ? blob.arrayBuffer().then(seal) : null, name: `lightstamp-${Math.floor(claim)}.${kind === 'video/mp4' ? 'mp4' : 'webm'}` });
  };
  recorder.start();
  startedAt = now();
  $('go').textContent = 'Stop and check it';
  $('go').disabled = true;
};
const stop = () => { if (recorder?.state === 'recording') recorder.stop(); };

function close() {
  session++;
  cancelAnimationFrame(raf);
  clearInterval(timer);
  if (recorder?.state === 'recording') recorder.stop();
  recorder = null;
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  cam.srcObject = null;
  stand?.dispose();
  stand = null;
  if (document.fullscreenElement) document.exitFullscreen();
  if (box.open) box.close();
}
$('closerec').onclick = close;
box.oncancel = (e) => { e.preventDefault(); close(); };
