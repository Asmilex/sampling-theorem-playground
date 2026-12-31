import { reconstruct, takeSamples, K_SINC, type Method } from "./dsp";

/** Factor de escala: 1 Hz de la señal suena a SCALE Hz. */
export const SCALE = 110;
const DUR = 1.6;
const RATE = 44100;

let ctx: AudioContext | null = null;
let current: AudioBufferSourceNode | null = null;

function render(f: (t: number) => number, fs: number | null, method: Method): Float32Array {
  const n = Math.round(DUR * RATE);
  const out = new Float32Array(n);
  const T = DUR * SCALE; // duración en tiempo de la señal
  const t0 = -T / 2;
  const tAt = (i: number) => t0 + (i / RATE) * SCALE;
  if (fs === null) {
    for (let i = 0; i < n; i++) out[i] = f(tAt(i));
  } else {
    const K = K_SINC;
    const s = takeSamples(f, fs, t0 - K / fs, t0 + T + K / fs);
    for (let i = 0; i < n; i++) out[i] = reconstruct(s, method, tAt(i), K);
  }
  return out;
}

/** Reproduce la señal original (fs = null) o la reconstruida desde sus muestras. */
export function play(f: (t: number) => number, fs: number | null, method: Method, onEnd?: () => void) {
  ctx ??= new AudioContext();
  current?.stop();
  const ref = render(f, null, method);
  const data = fs === null ? ref : render(f, fs, method);
  // Misma ganancia para las dos versiones, para poder compararlas.
  let peak = 0;
  for (const v of ref) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0 ? 0.7 / peak : 0;
  const fade = Math.round(0.02 * RATE);
  for (let i = 0; i < data.length; i++) {
    const env = Math.min(1, i / fade, (data.length - 1 - i) / fade);
    data[i] = Math.max(-1, Math.min(1, data[i] * g * env));
  }
  const buf = ctx.createBuffer(1, data.length, RATE);
  buf.copyToChannel(data as Float32Array<ArrayBuffer>, 0);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.onended = () => {
    if (current === src) current = null;
    onEnd?.();
  };
  src.start();
  current = src;
}
