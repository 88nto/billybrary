// Barcode reading: live camera (needs HTTPS or localhost) or a photo taken with the phone camera (works over plain HTTP).

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e'];

export const canLiveScan = () => window.isSecureContext && !!navigator.mediaDevices?.getUserMedia;

let zxing;
function loadZXing() {
  zxing ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = '/static/vendor/zxing.min.js';
    s.onload = () => resolve(window.ZXing);
    s.onerror = () => reject(new Error('Impossible de charger le lecteur de code-barres'));
    document.head.append(s);
  });
  return zxing;
}

function zxingHints(Z) {
  const hints = new Map();
  hints.set(Z.DecodeHintType.POSSIBLE_FORMATS, [Z.BarcodeFormat.EAN_13, Z.BarcodeFormat.EAN_8, Z.BarcodeFormat.UPC_A, Z.BarcodeFormat.UPC_E]);
  hints.set(Z.DecodeHintType.TRY_HARDER, true);
  return hints;
}

async function nativeDetector() {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const supported = await BarcodeDetector.getSupportedFormats();
    const formats = FORMATS.filter((f) => supported.includes(f));
    return formats.length ? new BarcodeDetector({ formats }) : null;
  } catch {
    return null;
  }
}

function scaled(bitmap, max) {
  const k = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bitmap.width * k);
  c.height = Math.round(bitmap.height * k);
  c.getContext('2d', { willReadFrequently: true }).drawImage(bitmap, 0, 0, c.width, c.height);
  return c;
}

/** Decode a barcode from a photo file. Returns the code or null. */
export async function decodeFile(file) {
  const bitmap = await createImageBitmap(file);
  const native = await nativeDetector();
  const Z = native ? null : await loadZXing();
  for (const max of [1400, 2200, 900]) {
    const canvas = scaled(bitmap, max);
    if (native) {
      const found = await native.detect(canvas).catch(() => []);
      if (found[0]) return found[0].rawValue;
      continue;
    }
    try {
      const reader = new Z.MultiFormatReader();
      const bin = new Z.BinaryBitmap(new Z.HybridBinarizer(new Z.HTMLCanvasElementLuminanceSource(canvas)));
      return reader.decode(bin, zxingHints(Z)).getText();
    } catch { /* not found at this scale */ }
  }
  return null;
}

/** Start live scanning into a <video>. Calls onCode(code) once per detection. Returns stop(). */
export async function startLive(video, onCode) {
  const constraints = { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false };
  const native = await nativeDetector();
  if (native) {
    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    video.srcObject = stream;
    video.setAttribute('playsinline', '');
    await video.play();
    let running = true;
    (async () => {
      while (running) {
        const found = await native.detect(video).catch(() => []);
        if (running && found[0]) onCode(found[0].rawValue);
        await new Promise((r) => setTimeout(r, 150));
      }
    })();
    return () => { running = false; stream.getTracks().forEach((t) => t.stop()); };
  }
  const Z = await loadZXing();
  const reader = new Z.BrowserMultiFormatReader(zxingHints(Z), 250);
  await reader.decodeFromConstraints(constraints, video, (result) => { if (result) onCode(result.getText()); });
  return () => reader.reset();
}

/** Shrink a photo before upload (phones produce 5–10 MB images). */
export async function shrinkImage(file, max = 1200) {
  const bitmap = await createImageBitmap(file);
  const canvas = scaled(bitmap, max);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.86));
}

export function beep() {
  try {
    navigator.vibrate?.(60);
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = 1320;
    g.gain.value = 0.06;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.09);
  } catch { /* no audio */ }
}
