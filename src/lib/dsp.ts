import type { Spectrum } from "./signals";

/** FFT radix-2 in situ. */
export function fft(re: Float64Array, im: Float64Array) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang);
    const wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** Espectro numérico: |FFT| de f en [-T/2, T/2] con ventana de Hann. Interpolado en ν ≥ 0. */
export function numericSpectrum(f: (t: number) => number, T = 64, N = 16384): Spectrum {
  const dt = T / N;
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  for (let j = 0; j < N; j++) {
    const t = -T / 2 + j * dt;
    const w = Math.sin((Math.PI * j) / N) ** 2;
    re[j] = f(t) * w;
  }
  fft(re, im);
  const half = N / 2;
  const mag = new Float64Array(half + 1);
  for (let k = 0; k <= half; k++) mag[k] = Math.hypot(re[k], im[k]) * dt;
  const df = 1 / T;
  return {
    kind: "cont",
    S: (nu) => {
      const x = nu / df;
      const k = Math.floor(x);
      if (k < 0 || k >= half) return 0;
      const u = x - k;
      return mag[k] * (1 - u) + mag[k + 1] * u;
    },
  };
}

/** Máximo del espectro y frecuencia a partir de la cual queda por debajo de tol·máximo. */
export function spectrumExtent(spec: Spectrum, tol = 1e-3, numax = 128) {
  if (spec.kind === "lines") {
    const max = Math.max(...spec.lines.map((l) => l.a), 0) || 1;
    const supp = Math.max(...spec.lines.filter((l) => l.a > tol * max).map((l) => l.f), 0);
    return { max, supp };
  }
  let max = 0;
  const n = 4096;
  const vals = new Float64Array(n + 1);
  for (let i = 0; i <= n; i++) {
    vals[i] = spec.S((numax * i) / n);
    if (vals[i] > max) max = vals[i];
  }
  if (max === 0) return { max: 1, supp: 0 };
  let last = 0;
  for (let i = 0; i <= n; i++) if (vals[i] > tol * max) last = i;
  return { max, supp: (numax * last) / n };
}

export type Method = "sinc" | "zoh" | "lin";

export interface Samples {
  n0: number;
  v: Float64Array;
  fs: number;
}

export function takeSamples(f: (t: number) => number, fs: number, t0: number, t1: number): Samples {
  const n0 = Math.ceil(t0 * fs);
  const n1 = Math.floor(t1 * fs);
  const v = new Float64Array(Math.max(0, n1 - n0 + 1));
  for (let i = 0; i < v.length; i++) v[i] = f((n0 + i) / fs);
  return { n0, v, fs };
}

/** Número de vecinos a cada lado en la serie cardinal truncada. */
export const K_SINC = 64;
/** Parámetro de la ventana de Kaiser: β = 9 deja el error de truncamiento por debajo de −90 dB. */
const BETA = 9;

// Bessel modificada de orden 0, por su serie.
function besselI0(x: number) {
  let sum = 1;
  let term = 1;
  for (let k = 1; k < 40; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
    if (term < 1e-12 * sum) break;
  }
  return sum;
}

// Ventana de Kaiser tabulada en [0, K]: w(x) = I0(β √(1 − (x/K)²)) / I0(β).
// Cortar la serie sinc de golpe deja pasar parte de las copias del espectro (tonos espurios
// a unos −35 dB); suavizar el corte con la ventana los baja por debajo de −90 dB.
const windows = new Map<number, Float64Array>();
const RES = 64;
function kaiser(K: number) {
  let w = windows.get(K);
  if (!w) {
    w = new Float64Array(K * RES + 2);
    const i0b = besselI0(BETA);
    for (let i = 0; i < w.length; i++) {
      const x = Math.min(1, i / (K * RES));
      w[i] = besselI0(BETA * Math.sqrt(1 - x * x)) / i0b;
    }
    windows.set(K, w);
  }
  return w;
}

export function reconstruct(s: Samples, method: Method, t: number, K = K_SINC): number {
  const u = t * s.fs;
  const at = (n: number) => {
    const i = n - s.n0;
    return i >= 0 && i < s.v.length ? s.v[i] : 0;
  };
  if (method === "zoh") return at(Math.floor(u));
  if (method === "lin") {
    const n = Math.floor(u);
    const r = u - n;
    return at(n) * (1 - r) + at(n + 1) * r;
  }
  // Serie cardinal con ventana de Kaiser. sin(π(u − n)) = (−1)^n sin(πu): un solo seno por punto.
  const m = Math.round(u);
  if (Math.abs(u - m) < 1e-9) return at(m);
  const w = kaiser(K);
  const lo = Math.max(m - K, s.n0);
  const hi = Math.min(m + K, s.n0 + s.v.length - 1);
  let acc = 0;
  for (let n = lo; n <= hi; n++) {
    const x = u - n;
    const ax = Math.abs(x) * RES;
    const j = Math.floor(ax);
    if (j >= K * RES) continue;
    const win = w[j] + (w[j + 1] - w[j]) * (ax - j);
    const term = (s.v[n - s.n0] / x) * win;
    acc += n & 1 ? -term : term;
  }
  return (Math.sin(Math.PI * u) / Math.PI) * acc;
}
