// Citirea codului de bare: cititorul nativ dacă există, altfel ZXing.
import { normalizeCode, validCode } from './calc.js';
const FORMATS = ['ean_13', 'ean_8', 'upc_a'];
let detector;
async function getDetector() {
  if (detector) return detector;
  if ('BarcodeDetector' in window) {
    try {
      const has = await window.BarcodeDetector.getSupportedFormats();
      if (FORMATS.every(f => has.includes(f))) return detector = new window.BarcodeDetector({ formats: FORMATS });
    } catch { /* trecem pe ZXing */ }
  }
  if (!window.BarcodeDetectionAPI) throw new Error('Cititorul de coduri nu s-a încărcat. Verifică internetul și redeschide aplicația.');
  return detector = new window.BarcodeDetectionAPI.BarcodeDetector({ formats: FORMATS });
}
export async function readImage(src) {
  for (const h of await (await getDetector()).detect(src)) {
    const code = normalizeCode(h.rawValue);
    if (validCode(code)) return code;
  }
  return null;
}
// Pregătește ZXing din timp, ca prima scanare să fie rapidă și să meargă offline.
export async function warmUp() {
  const c = document.createElement('canvas'); c.width = c.height = 32; c.getContext('2d').fillRect(0, 0, 32, 32);
  try { await readImage(c); } catch { /* reîncercăm la scanare */ }
}

export async function start(video, onCode, onError) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Browserul nu dă acces la cameră. Pe telefon, aplicația trebuie deschisă prin HTTPS.');
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  let live = true, last = '', timer;
  const stop = () => { live = false; clearTimeout(timer); stream.getTracks().forEach(t => t.stop()); video.srcObject = null; };
  try { video.srcObject = stream; await video.play(); } catch (e) { stop(); throw e; }
  const track = stream.getVideoTracks()[0];
  let fails = 0;
  const loop = async () => {
    if (!live) return;
    try {
      const code = video.readyState >= 2 ? await readImage(video) : null;
      if (!live) return;
      fails = 0;
      if (code && code === last) { stop(); navigator.vibrate?.(60); onCode(code); return; } // două citiri identice
      if (code) last = code;
    } catch (e) { if (++fails === 5) { stop(); onError(e); return; } }
    if (live) timer = setTimeout(loop, 100);
  };
  loop();
  const canTorch = !!track.getCapabilities?.().torch;
  return { stop, torch: canTorch ? on => track.applyConstraints({ advanced: [{ torch: on }] }) : null };
}
