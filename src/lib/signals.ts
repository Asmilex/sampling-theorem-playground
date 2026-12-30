// Atlas de señales. Tiempo en segundos y frecuencia en hercios, como Shannon.
// Cada señal da f(t) y, cuando se conoce, su espectro exacto (módulo, simétrico en ν).
// Sin espectro exacto, la app lo calcula con una FFT.

export const TAU = 2 * Math.PI;

export const sinc = (x: number) => (Math.abs(x) < 1e-12 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));

export interface ParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: number;
  unit?: string;
}

/** Espectro en ν ≥ 0; se refleja para ν < 0 (señales reales). */
export type Spectrum =
  | { kind: "cont"; S: (nu: number) => number }
  | { kind: "lines"; lines: { f: number; a: number }[] };

export interface Built {
  f: (t: number) => number;
  spec?: Spectrum;
  /** Banda W en Hz si es de banda limitada; null si no lo es. */
  band: number | null;
}

export interface SignalDef {
  id: string;
  name: string;
  params: ParamDef[];
  /** Semiancho de la ventana de tiempo por defecto, en segundos. */
  view: number;
  make: (p: Record<string, number>) => Built;
}

type P = Record<string, number>;

// Generador pseudoaleatorio con semilla (mulberry32).
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// B-spline cúbico con nodos equiespaciados, soporte [0, 4] y máximo 2/3 en x = 2.
function bspline3(x: number) {
  if (x <= 0 || x >= 4) return 0;
  if (x < 1) return (x * x * x) / 6;
  if (x < 2) return (-3 * x ** 3 + 12 * x * x - 12 * x + 4) / 6;
  if (x < 3) return (3 * x ** 3 - 24 * x * x + 60 * x - 44) / 6;
  return (4 - x) ** 3 / 6;
}

export const SIGNALS: SignalDef[] = [
  {
    id: "tonos",
    name: "Tonos",
    view: 1.5,
    params: [
      { key: "f1", label: "f₁", min: 0.1, max: 20, step: 0.05, value: 3, unit: "Hz" },
      { key: "f2", label: "f₂", min: 0.1, max: 20, step: 0.05, value: 7.5, unit: "Hz" },
      { key: "a2", label: "a₂", min: 0, max: 1, step: 0.01, value: 0.5 },
    ],
    make: ({ f1, f2, a2 }: P) => ({
      f: (t) => Math.cos(TAU * f1 * t) + a2 * Math.cos(TAU * f2 * t),
      spec: { kind: "lines", lines: [{ f: f1, a: 1 }, ...(a2 > 0 ? [{ f: f2, a: a2 }] : [])] },
      band: Math.max(f1, a2 > 0 ? f2 : 0),
    }),
  },
  {
    id: "modulada",
    name: "Modulada",
    view: 1.5,
    params: [
      { key: "fc", label: "portadora", min: 0.5, max: 20, step: 0.05, value: 6, unit: "Hz" },
      { key: "fm", label: "moduladora", min: 0.1, max: 5, step: 0.05, value: 1, unit: "Hz" },
      { key: "m", label: "índice", min: 0, max: 1, step: 0.01, value: 0.8 },
    ],
    make: ({ fc, fm, m }: P) => ({
      f: (t) => (1 + m * Math.cos(TAU * fm * t)) * Math.cos(TAU * fc * t),
      spec: {
        kind: "lines",
        lines: [
          { f: fc, a: 1 },
          { f: fc + fm, a: m / 2 },
          { f: Math.abs(fc - fm), a: m / 2 },
        ],
      },
      band: fc + fm,
    }),
  },
  {
    id: "cuadrada",
    name: "Cuadrada",
    view: 1.5,
    params: [
      { key: "f0", label: "f₀", min: 0.1, max: 8, step: 0.05, value: 1.2, unit: "Hz" },
      { key: "N", label: "armónicos", min: 1, max: 41, step: 2, value: 9 },
    ],
    make: ({ f0, N }: P) => {
      const ks: number[] = [];
      for (let k = 1; k <= N; k += 2) ks.push(k);
      return {
        f: (t) => (4 / Math.PI) * ks.reduce((s, k) => s + Math.sin(TAU * k * f0 * t) / k, 0),
        spec: { kind: "lines", lines: ks.map((k) => ({ f: k * f0, a: 1 / k })) },
        band: ks[ks.length - 1] * f0,
      };
    },
  },
  {
    id: "sinc",
    name: "Seno cardinal",
    view: 1.5,
    params: [{ key: "W", label: "W", min: 0.25, max: 12, step: 0.05, value: 3, unit: "Hz" }],
    make: ({ W }: P) => ({
      f: (t) => sinc(2 * W * t),
      spec: { kind: "cont", S: (nu) => (nu <= W ? 1 : 0) },
      band: W,
    }),
  },
  {
    id: "sinc2",
    name: "Sinc²",
    view: 1.5,
    params: [{ key: "W", label: "W", min: 0.25, max: 12, step: 0.05, value: 4, unit: "Hz" }],
    make: ({ W }: P) => ({
      f: (t) => sinc(W * t) ** 2,
      spec: { kind: "cont", S: (nu) => Math.max(0, 1 - nu / W) },
      band: W,
    }),
  },
  {
    id: "banda",
    name: "Banda arbitraria",
    view: 2,
    params: [
      { key: "W", label: "W", min: 0.5, max: 12, step: 0.05, value: 4, unit: "Hz" },
      { key: "semilla", label: "semilla", min: 1, max: 99, step: 1, value: 7 },
    ],
    // Suma de bultos B-spline cúbicos dentro de [-W, W]. En el tiempo, cada uno es
    // (3 A a / 2) sinc(a t)^4, modulado a ±c: forma cerrada y banda exactamente limitada.
    make: ({ W, semilla }: P) => {
      const r = rng(semilla * 7919);
      const n = 3 + Math.floor(r() * 3);
      const bumps = Array.from({ length: n }, () => {
        const w = W * (0.25 + 0.5 * r());
        const c = r() * (W - w / 2);
        return { c, a: w / 4, A: 0.3 + 0.7 * r() };
      });
      const one = (nu: number, b: (typeof bumps)[number]) =>
        (b.A * bspline3((nu - b.c) / b.a + 2)) / (2 / 3) + (b.A * bspline3((-nu - b.c) / b.a + 2)) / (2 / 3);
      return {
        f: (t) =>
          bumps.reduce((s, b) => s + 1.5 * b.A * b.a * sinc(b.a * t) ** 4 * 2 * Math.cos(TAU * b.c * t), 0),
        spec: { kind: "cont", S: (nu) => bumps.reduce((s, b) => s + one(nu, b), 0) },
        band: W,
      };
    },
  },
  {
    id: "gauss",
    name: "Gaussiana",
    view: 1,
    params: [{ key: "s", label: "σ", min: 0.02, max: 1, step: 0.005, value: 0.12, unit: "s" }],
    make: ({ s }: P) => ({
      f: (t) => Math.exp(-(t * t) / (2 * s * s)),
      spec: { kind: "cont", S: (nu) => Math.exp(-2 * Math.PI ** 2 * s * s * nu * nu) },
      band: null,
    }),
  },
  {
    id: "pulso",
    name: "Pulso",
    view: 1.5,
    params: [{ key: "a", label: "anchura", min: 0.05, max: 3, step: 0.01, value: 0.6, unit: "s" }],
    make: ({ a }: P) => ({
      f: (t) => (Math.abs(t) < a / 2 ? 1 : Math.abs(t) === a / 2 ? 0.5 : 0),
      spec: { kind: "cont", S: (nu) => Math.abs(sinc(a * nu)) },
      band: null,
    }),
  },
  {
    id: "chirp",
    name: "Chirp",
    view: 2,
    params: [
      { key: "f0", label: "f inicial", min: 0, max: 15, step: 0.05, value: 1, unit: "Hz" },
      { key: "f1", label: "f final", min: 0, max: 20, step: 0.05, value: 10, unit: "Hz" },
      { key: "D", label: "duración", min: 0.5, max: 6, step: 0.05, value: 3, unit: "s" },
    ],
    make: ({ f0, f1, D }: P) => ({
      f: (t) => {
        const u = t + D / 2;
        if (u <= 0 || u >= D) return 0;
        const w = Math.sin((Math.PI * u) / D) ** 2;
        return w * Math.cos(TAU * (f0 * u + ((f1 - f0) * u * u) / (2 * D)));
      },
      band: null,
    }),
  },
];

// ── Expresión libre ──
const H = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan, exp: Math.exp, log: Math.log, sqrt: Math.sqrt,
  abs: Math.abs, sign: Math.sign, floor: Math.floor, ceil: Math.ceil, round: Math.round,
  min: Math.min, max: Math.max, pow: Math.pow, atan: Math.atan, sinh: Math.sinh, cosh: Math.cosh,
  tanh: Math.tanh, PI: Math.PI, pi: Math.PI, e: Math.E, tau: TAU,
  sinc,
  rect: (x: number) => (Math.abs(x) <= 0.5 ? 1 : 0),
  tri: (x: number) => Math.max(0, 1 - Math.abs(x)),
  gauss: (x: number) => Math.exp((-x * x) / 2),
  step: (x: number) => (x >= 0 ? 1 : 0),
  square: (x: number) => (Math.sin(TAU * x) >= 0 ? 1 : -1),
  saw: (x: number) => 2 * (x - Math.floor(x + 0.5)),
};

export const DEFAULT_EXPR = "sin(tau*2*t) + 0.6*sinc(6*t) * cos(tau*9*t)";

export function compileExpr(src: string): ((t: number) => number) | null {
  try {
    // Función no estricta para poder usar `with`: así la expresión ve sin, cos, pi… sin prefijos.
    const fn = new Function("H", "t", `with (H) { return (${src.replace(/\^/g, "**")}); }`) as (
      h: typeof H,
      t: number,
    ) => number;
    for (const t of [0, 0.123, -0.77, 1.9]) {
      const v = fn(H, t);
      if (typeof v !== "number" || Number.isNaN(v)) return null;
    }
    return (t) => {
      const v = fn(H, t);
      return Number.isFinite(v) ? v : 0;
    };
  } catch {
    return null;
  }
}

export const EXPR_SIGNAL: SignalDef = {
  id: "expr",
  name: "f(t) = …",
  view: 2,
  params: [],
  make: () => ({ f: compileExpr(DEFAULT_EXPR)!, band: null }),
};
