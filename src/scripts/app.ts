import { SIGNALS, EXPR_SIGNAL, DEFAULT_EXPR, compileExpr, type SignalDef, type Spectrum, type Built } from "../lib/signals";
import { numericSpectrum, spectrumExtent, takeSamples, reconstruct, K_SINC, type Method } from "../lib/dsp";
import { Plot, C, FONT, DITHER, oneBit, fmt } from "../lib/plot";
import { play } from "../lib/audio";

const ALL: SignalDef[] = [...SIGNALS, EXPR_SIGNAL];
const FS_MIN = 0.25;
const FS_MAX = 64;
const fsToSlider = (fs: number) => (1000 * Math.log(fs / FS_MIN)) / Math.log(FS_MAX / FS_MIN);
const sliderToFs = (v: number) => FS_MIN * (FS_MAX / FS_MIN) ** (v / 1000);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// ── Estado ──
const state = {
  sig: "tonos",
  params: Object.fromEntries(ALL.map((s) => [s.id, Object.fromEntries(s.params.map((p) => [p.key, p.value]))])) as Record<
    string,
    Record<string, number>
  >,
  expr: DEFAULT_EXPR,
  fs: 10,
  tv: 1.5,
  fv: 24,
  method: "sinc" as Method,
  layers: { orig: true, samples: true, recon: true, error: false, atoms: false } as Record<string, boolean>,
  flayers: { copies: true, alias: true, log: false } as Record<string, boolean>,
};

const current = () => ALL.find((s) => s.id === state.sig) ?? ALL[0];

let built: Built;
let spec: Spectrum;
let ext = { max: 1, supp: 1 };
let exprOk = true;
let lastErr = 0;

function rebuild() {
  const def = current();
  if (def.id === "expr") {
    const f = compileExpr(state.expr);
    exprOk = !!f;
    built = { f: f ?? (() => 0), band: null };
  } else {
    built = def.make(state.params[def.id]);
  }
  spec = built.spec ?? numericSpectrum(built.f);
  ext = spectrumExtent(spec);
}

/** Banda efectiva: W si es de banda limitada; si no, donde el espectro cae por debajo de 10⁻³. */
const bandEff = () => built.band ?? ext.supp;

// ── Lienzos ──
const pt = new Plot($<HTMLCanvasElement>("cv-time"));
const pf = new Plot($<HTMLCanvasElement>("cv-freq"));
pf.pad.t = 26;

// Estilos de 1 bit. Tiempo: f continua, reconstrucción discontinua, muestras como
// cuadrados con halo, átomos sinc punteados, error tramado al 25 %.
// Frecuencia: copia central tramada al 50 %, copias al 25 %, aliasing en tinta sólida,
// y lo que queda fuera de la banda, «apagado» con un tramado de papel.
const PAT: Record<string, CanvasPattern> = {};
function pat(c: CanvasRenderingContext2D, key: keyof typeof DITHER, paper = false) {
  const k = key + (paper ? "-p" : "");
  if (!PAT[k]) {
    const rows = DITHER[key];
    const cv = document.createElement("canvas");
    cv.width = rows[0].length;
    cv.height = rows.length;
    const g = cv.getContext("2d")!;
    g.fillStyle = paper ? C.paper : C.ink;
    rows.forEach((r, y) => [...r].forEach((ch, x) => ch === "#" && g.fillRect(x, y, 1, 1)));
    PAT[k] = c.createPattern(cv, "repeat")!;
  }
  return PAT[k];
}

/** Cuadrado relleno con un halo de papel, para que destaque sobre cualquier fondo. */
function marker(c: CanvasRenderingContext2D, x: number, y: number, r: number, hollow = false) {
  const X = Math.round(x);
  const Y = Math.round(y);
  c.fillStyle = C.paper;
  c.fillRect(X - r - 1, Y - r - 1, 2 * r + 2, 2 * r + 2);
  c.fillStyle = C.ink;
  c.fillRect(X - r, Y - r, 2 * r, 2 * r);
  if (hollow && r > 1) {
    c.fillStyle = C.paper;
    c.fillRect(X - r + 1, Y - r + 1, 2 * r - 2, 2 * r - 2);
  }
}

function drawTime() {
  const p = pt;
  const c = p.ctx;
  const { fs, tv } = state;
  const f = built.f;
  p.clear();
  if (p.w === 0) return;

  const N = Math.max(200, Math.round(p.right - p.left));
  const ts = new Float64Array(N + 1);
  const ys = new Float64Array(N + 1);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i <= N; i++) {
    ts[i] = -tv + (2 * tv * i) / N;
    ys[i] = f(ts[i]);
    lo = Math.min(lo, ys[i]);
    hi = Math.max(hi, ys[i]);
  }
  lo = Math.min(lo, 0);
  hi = Math.max(hi, 0);
  if (hi - lo < 1e-9) {
    lo -= 1;
    hi += 1;
  }
  const padY = 0.14 * (hi - lo);
  p.domain(-tv, tv, lo - padY, hi + padY);
  p.grid({ xUnit: "s", yTicks: true });

  const K = state.method === "sinc" ? K_SINC : 2;
  const S = takeSamples(f, fs, -tv - K / fs, tv + K / fs);
  const rs = new Float64Array(N + 1);
  let e2 = 0;
  let s2 = 0;
  for (let i = 0; i <= N; i++) {
    rs[i] = reconstruct(S, state.method, ts[i]);
    e2 += (rs[i] - ys[i]) ** 2;
    s2 += ys[i] ** 2;
  }
  lastErr = s2 > 0 ? Math.sqrt(e2 / s2) : 0;

  c.save();
  p.clipPlot();

  if (state.layers.error) {
    c.beginPath();
    for (let i = 0; i <= N; i++) (i ? c.lineTo : c.moveTo).call(c, p.X(ts[i]), p.Y(ys[i]));
    for (let i = N; i >= 0; i--) c.lineTo(p.X(ts[i]), p.Y(rs[i]));
    c.closePath();
    c.fillStyle = pat(c, "d50");
    c.fill();
  }

  const nA = Math.ceil(-tv * fs);
  const nB = Math.floor(tv * fs);
  const count = nB - nA + 1;

  if (state.layers.atoms && state.method === "sinc" && count <= 160) {
    c.strokeStyle = C.ink;
    c.lineWidth = 1.2;
    c.setLineDash([1, 2]);
    const span = 8 / fs;
    for (let n = nA; n <= nB; n++) {
      const v = S.v[n - S.n0];
      if (Math.abs(v) < 1e-6) continue;
      const tn = n / fs;
      const a = Math.max(-tv, tn - span);
      const b = Math.min(tv, tn + span);
      const m = Math.max(24, Math.round(((b - a) / (2 * tv)) * N));
      c.beginPath();
      for (let j = 0; j <= m; j++) {
        const t = a + ((b - a) * j) / m;
        const u = fs * t - n;
        const s = Math.abs(u) < 1e-12 ? 1 : Math.sin(Math.PI * u) / (Math.PI * u);
        (j ? c.lineTo : c.moveTo).call(c, p.X(t), p.Y(v * s));
      }
      c.stroke();
    }
    c.setLineDash([]);
  }

  if (state.layers.orig) {
    p.path(ts, ys);
    c.strokeStyle = C.ink;
    c.lineWidth = 2;
    c.stroke();
  }

  if (state.layers.recon) {
    p.path(ts, rs);
    // Halo de papel para separarla de f donde se cruzan.
    if (state.layers.orig) {
      c.strokeStyle = C.paper;
      c.lineWidth = 5;
      c.setLineDash([8, 6]);
      c.stroke();
    }
    c.strokeStyle = C.ink;
    c.lineWidth = state.layers.orig ? 2.5 : 2;
    c.setLineDash(state.layers.orig ? [8, 6] : []);
    c.stroke();
    c.setLineDash([]);
  }

  if (state.layers.samples && count > 0) {
    const y0 = Math.round(p.Y(0));
    const dense = count > 260;
    for (let n = nA; n <= nB; n++) {
      const v = S.v[n - S.n0];
      const x = Math.round(p.X(n / fs));
      const y = p.Y(v);
      if (!dense) {
        c.fillStyle = C.ink;
        c.fillRect(x, Math.min(y0, Math.round(y)), 1, Math.abs(Math.round(y) - y0));
      }
      marker(c, x, y, dense ? 1 : 3);
    }
  }
  c.restore();
  p.flush();
}

function drawFreq() {
  const p = pf;
  const c = p.ctx;
  const { fs, fv } = state;
  p.clear();
  if (p.w === 0) return;
  p.domain(-fv, fv, 0, 1.12);

  const xa = Math.round(p.X(-fs / 2));
  const xb = Math.round(p.X(fs / 2));
  // Fuera de la banda de Nyquist, fondo de puntos; dentro, papel limpio.
  c.save();
  p.clipPlot();
  c.fillStyle = pat(c, "d12");
  c.fillRect(p.left, p.top - 6, xa - p.left, p.bottom - p.top + 6);
  c.fillRect(xb, p.top - 6, p.right - xb, p.bottom - p.top + 6);
  c.restore();
  p.grid({ xUnit: "Hz" });

  // Escala lineal o en dB (60 dB de rango), normalizada al máximo del espectro.
  const tr = state.flayers.log ? (v: number) => (v <= 1e-3 ? 0 : 1 + Math.log10(v) / 3) : (v: number) => v;
  const Sn = (nu: number) => (spec.kind === "cont" ? tr(spec.S(Math.abs(nu)) / ext.max) : 0);
  const B = bandEff();
  let kmin = Math.ceil((-fv - B) / fs);
  let kmax = Math.floor((fv + B) / fs);
  if (kmax - kmin > 400) {
    kmin = Math.max(kmin, -200);
    kmax = Math.min(kmax, 200);
  }
  const inBand = (nu: number) => Math.abs(nu) < fs / 2 - 1e-9;

  c.save();
  p.clipPlot();

  if (spec.kind === "cont") {
    const M = Math.max(300, Math.round(p.right - p.left));
    const nus = new Float64Array(M + 1);
    for (let i = 0; i <= M; i++) nus[i] = -fv + (2 * fv * i) / M;
    const copy = (k: number) => {
      const y = new Float64Array(M + 1);
      for (let i = 0; i <= M; i++) y[i] = Sn(nus[i] - k * fs);
      return y;
    };
    const copies: Float64Array[] = [];
    if (state.flayers.copies || state.flayers.alias) {
      for (let k = kmin; k <= kmax; k++) if (k !== 0) copies.push(copy(k));
    }
    if (state.flayers.copies) {
      for (const y of copies) {
        p.area(nus, y);
        c.fillStyle = C.paper;
        c.fill();
        c.fillStyle = pat(c, "hatch");
        c.fill();
      }
      c.strokeStyle = C.ink;
      c.lineWidth = 1.2;
      for (const y of copies) {
        p.path(nus, y);
        c.stroke();
      }
    }
    const y0 = copy(0);
    p.area(nus, y0);
    c.fillStyle = C.paper;
    c.fill();
    c.fillStyle = pat(c, "d50");
    c.fill();
    p.path(nus, y0);
    c.strokeStyle = C.ink;
    c.lineWidth = 2;
    c.stroke();

    if (state.flayers.alias) {
      c.save();
      c.beginPath();
      c.rect(xa, 0, xb - xa, p.h);
      c.clip();
      for (const y of copies) {
        p.area(nus, y);
        c.fillStyle = C.ink;
        c.fill();
      }
      c.restore();
    }
  } else {
    const yBase = Math.round(p.Y(0));
    const stem = (nu: number, a: number, kind: "main" | "lost" | "copy" | "alias") => {
      const x = Math.round(p.X(nu));
      const y = Math.round(p.Y(a));
      c.fillStyle = C.ink;
      if (kind === "main" || kind === "alias") {
        const w = kind === "alias" ? 4 : 2;
        c.fillRect(x - w / 2, y, w, yBase - y);
        marker(c, x, y, kind === "alias" ? 5 : 4);
      } else {
        for (let yy = y; yy < yBase; yy += 3) c.fillRect(x, yy, 1, 1);
        marker(c, x, y, 3, true);
      }
    };
    for (const l of spec.lines) {
      const a = tr(l.a / ext.max);
      for (const sgn of l.f === 0 ? [1] : [1, -1]) {
        for (let k = kmin; k <= kmax; k++) {
          const nu = sgn * l.f + k * fs;
          if (Math.abs(nu) > fv) continue;
          if (k === 0) stem(nu, a, inBand(nu) ? "main" : "lost");
          else if (inBand(nu) && state.flayers.alias) stem(nu, a, "alias");
          else if (state.flayers.copies) stem(nu, a, "copy");
        }
      }
    }
  }

  c.restore();

  // Marcas: ±W y ±fs/2 con tiradores.
  c.save();
  c.font = FONT;
  c.textAlign = "center";
  c.textBaseline = "bottom";
  c.fillStyle = C.ink;
  if (built.band !== null) {
    for (const s of [-1, 1]) {
      const x = Math.round(p.X(s * built.band));
      if (x < p.left || x > p.right) continue;
      for (let y = p.top; y < p.bottom; y += 4) c.fillRect(x, y, 1, 2);
    }
  }
  for (const [s, x] of [[-1, xa], [1, xb]] as const) {
    if (x < p.left - 1 || x > p.right + 1) continue;
    c.fillRect(x - 1, p.top - 4, 2, p.bottom - p.top + 4);
    const r = hoverHandle === s ? 6 : 4;
    marker(c, x, p.top - 4, r);
    c.fillStyle = C.ink;
    c.fillText(s < 0 ? "−fs/2" : "fs/2", x, p.top - 13);
  }
  c.restore();
  p.flush();
}

// ── UI ──
const readouts = $("readouts");
const chip = $("chip");
const fsIn = $<HTMLInputElement>("fs");
const fsOut = $<HTMLOutputElement>("fs-out");

function updateReadouts() {
  const W = built.band;
  const need = 2 * bandEff();
  readouts.innerHTML =
    `<span>Ts<b>${fmt(1 / state.fs, 3)} s</b></span>` +
    `<span>fs/2<b>${fmt(state.fs / 2)} Hz</b></span>` +
    `<span>2W<b>${W === null ? "∞" : fmt(need) + " Hz"}</b></span>` +
    `<span>ε<b>${fmt(100 * lastErr, lastErr < 0.01 ? 2 : 1)} %</b></span>`;
  if (W === null) {
    chip.className = "chip inf";
    chip.textContent = "band ∞";
  } else {
    const strict = spec.kind === "lines";
    const ok = strict ? state.fs > need + 1e-9 : state.fs >= need - 1e-9;
    chip.className = ok ? "chip ok" : "chip alias";
    chip.textContent = ok ? "fs ≥ 2W" : "aliasing";
  }
  fsOut.textContent = fmt(state.fs, state.fs < 10 ? 2 : 1);
  drawCrank();
  fsIn.value = String(Math.round(fsToSlider(state.fs)));
  fsIn.style.setProperty("--p", `${(+fsIn.value / 10).toFixed(1)}%`);
}

let dirty = false;
function invalidate() {
  if (dirty) return;
  dirty = true;
  requestAnimationFrame(() => {
    dirty = false;
    drawTime();
    drawFreq();
    updateReadouts();
    saveHash();
  });
}

function setFs(v: number) {
  state.fs = clamp(v, FS_MIN, FS_MAX);
  invalidate();
}

// Atlas
const atlas = $("atlas");
const thumbs = new Map<string, HTMLCanvasElement>();

function drawThumb(def: SignalDef) {
  const cv = thumbs.get(def.id)!;
  const r = cv.getBoundingClientRect();
  if (r.width === 0) return;
  const W = Math.round(r.width);
  const Hh = Math.round(r.height);
  cv.width = W;
  cv.height = Hh;
  const c = cv.getContext("2d", { willReadFrequently: true })!;
  c.fillStyle = C.paper;
  c.fillRect(0, 0, W, Hh);
  let f: (t: number) => number;
  if (def.id === state.sig) f = built.f;
  else if (def.id === "expr") f = compileExpr(state.expr) ?? (() => 0);
  else f = def.make(state.params[def.id]).f;
  const ys = Array.from({ length: W + 1 }, (_, i) => f(-def.view + (2 * def.view * i) / W));
  const lo = Math.min(...ys, 0);
  const hi = Math.max(...ys, 0);
  const sy = (v: number) => Hh - 3 - ((v - lo) / (hi - lo || 1)) * (Hh - 6);
  c.fillStyle = C.ink;
  for (let x = 0; x < W; x += 3) c.fillRect(x, Math.round(sy(0)), 1, 1);
  c.strokeStyle = C.ink;
  c.lineWidth = 1.5;
  c.beginPath();
  ys.forEach((v, i) => (i ? c.lineTo(i, sy(v)) : c.moveTo(i, sy(v))));
  c.stroke();
  // Seleccionada: en negativo, como la selección de Pulp.
  oneBit(c, def.id === state.sig);
}

function badgeFor(def: SignalDef) {
  if (def.id === "expr") return "";
  const b = def.make(state.params[def.id]).band;
  return b === null ? "∞" : `W ${fmt(b, 1)}`;
}

function buildAtlas() {
  atlas.innerHTML = "";
  for (const def of ALL) {
    const card = document.createElement("button");
    card.className = "card";
    card.dataset.id = def.id;
    card.innerHTML = `<canvas></canvas><span class="name"><span>${def.name}</span><span class="badge"></span></span>`;
    card.onclick = () => selectSignal(def.id);
    atlas.append(card);
    thumbs.set(def.id, card.querySelector("canvas")!);
  }
}

function refreshAtlas(all = false) {
  for (const card of atlas.querySelectorAll<HTMLButtonElement>(".card")) {
    const def = ALL.find((s) => s.id === card.dataset.id)!;
    const was = card.classList.contains("on");
    card.classList.toggle("on", def.id === state.sig);
    if (all || def.id === state.sig || was) {
      drawThumb(def);
      card.querySelector(".badge")!.textContent = badgeFor(def);
    }
  }
}

// Parámetros
const paramsEl = $("params");

function sliderFill(inp: HTMLInputElement) {
  const p = ((+inp.value - +inp.min) / (+inp.max - +inp.min)) * 100;
  inp.style.setProperty("--p", `${p.toFixed(1)}%`);
}

function buildParams() {
  const def = current();
  paramsEl.innerHTML = "";
  $("params-title").textContent = def.id === "expr" ? "f(t) =" : def.name.toLowerCase();
  if (def.id === "expr") {
    const ta = document.createElement("textarea");
    ta.spellcheck = false;
    ta.value = state.expr;
    ta.classList.toggle("bad", !exprOk);
    ta.oninput = () => {
      state.expr = ta.value;
      rebuild();
      ta.classList.toggle("bad", !exprOk);
      refreshAtlas();
      invalidate();
    };
    paramsEl.append(ta);
    return;
  }
  for (const pd of def.params) {
    const wrap = document.createElement("div");
    wrap.className = "param" + (pd.key === "semilla" ? " dice" : "");
    const val = state.params[def.id][pd.key];
    wrap.innerHTML = `<label><span>${pd.label}</span><output></output></label>`;
    const out = wrap.querySelector("output")!;
    const inp = document.createElement("input");
    Object.assign(inp, { type: "range", min: pd.min, max: pd.max, step: pd.step, value: val });
    const show = () => {
      out.textContent = `${fmt(+inp.value, 3)}${pd.unit ? " " + pd.unit : ""}`;
      sliderFill(inp);
    };
    inp.oninput = () => {
      state.params[def.id][pd.key] = +inp.value;
      show();
      rebuild();
      refreshAtlas();
      invalidate();
    };
    show();
    if (pd.key === "semilla") {
      const dice = document.createElement("button");
      dice.innerHTML =
        '<svg viewBox="0 0 16 16"><rect x="1.5" y="1.5" width="13" height="13" rx="3" fill="none" stroke="currentColor" stroke-width="1.4"/><circle cx="5.2" cy="5.2" r="1.3"/><circle cx="10.8" cy="10.8" r="1.3"/><circle cx="8" cy="8" r="1.3"/></svg>';
      dice.title = "random";
      dice.onclick = () => {
        inp.value = String(1 + Math.floor(Math.random() * pd.max));
        inp.dispatchEvent(new Event("input"));
      };
      wrap.querySelector("label")!.append(dice);
    }
    wrap.append(inp);
    paramsEl.append(wrap);
  }
}

function selectSignal(id: string) {
  state.sig = id;
  state.tv = current().view;
  rebuild();
  // Ventana de frecuencia a la medida de la señal y de fs.
  state.fv = clamp(Math.max(2.5 * bandEff(), 1.6 * state.fs), 2, 128);
  buildParams();
  refreshAtlas(true);
  invalidate();
}

// Capas
function buildToggles(el: HTMLElement, layers: Record<string, boolean>, defs: [string, string, string][]) {
  el.innerHTML = "";
  for (const [key, label, color] of defs) {
    const b = document.createElement("button");
    b.innerHTML = `<i></i>${label}`;
    b.style.setProperty("--c", color);
    b.classList.toggle("on", layers[key]);
    b.onclick = () => {
      layers[key] = !layers[key];
      b.classList.toggle("on", layers[key]);
      invalidate();
    };
    el.append(b);
  }
}

const initToggles = () => {
buildToggles($("layers"), state.layers, [
  ["orig", "f", C.blue],
  ["samples", "f(n/fs)", C.red],
  ["recon", "rec", C.orange],
  ["atoms", "sinc", C.lilac],
  ["error", "f − rec", "rgba(210,58,47,0.5)"],
]);
buildToggles($("flayers"), state.flayers, [
  ["copies", "copies", C.lilac],
  ["alias", "aliasing", C.red],
  ["log", "dB", C.ink],
]);
};

const methodEl = $("method");
for (const [m, label] of [["sinc", "sinc"], ["lin", "linear"], ["zoh", "hold"]] as [Method, string][]) {
  const b = document.createElement("button");
  b.textContent = label;
  b.dataset.m = m;
  b.onclick = () => {
    state.method = m;
    syncMethod();
    invalidate();
  };
  methodEl.append(b);
}
const syncMethod = () =>
  methodEl.querySelectorAll<HTMLButtonElement>("button").forEach((b) => b.classList.toggle("on", b.dataset.m === state.method));

// fs
fsIn.oninput = () => setFs(sliderToFs(+fsIn.value));
$("snap").onclick = () => setFs(2 * bandEff());
$("half").onclick = () => setFs(state.fs / 2);
$("dbl").onclick = () => setFs(state.fs * 2);

// Manivela: el ángulo es log2(fs) · 2π, así que una vuelta completa duplica fs.
const crank = $<HTMLCanvasElement>("crank");
function drawCrank() {
  const r = crank.getBoundingClientRect();
  if (r.width === 0) return;
  const S = Math.round(r.width);
  crank.width = S;
  crank.height = S;
  const c = crank.getContext("2d", { willReadFrequently: true })!;
  c.fillStyle = C.paper;
  c.fillRect(0, 0, S, S);
  const m = S / 2;
  const R = S / 2 - 3;
  // Disco con borde grueso y marcas cada octavo de vuelta.
  c.fillStyle = C.ink;
  c.beginPath();
  c.arc(m, m, R, 0, 2 * Math.PI);
  c.fill();
  c.fillStyle = C.paper;
  c.beginPath();
  c.arc(m, m, R - 2, 0, 2 * Math.PI);
  c.fill();
  c.fillStyle = C.ink;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    c.fillRect(Math.round(m + (R - 6) * Math.cos(a)) - 1, Math.round(m + (R - 6) * Math.sin(a)) - 1, 2, 2);
  }
  const ang = Math.log2(state.fs) * 2 * Math.PI - Math.PI / 2;
  const kx = m + (R - 12) * Math.cos(ang);
  const ky = m + (R - 12) * Math.sin(ang);
  c.strokeStyle = C.ink;
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(m, m);
  c.lineTo(kx, ky);
  c.stroke();
  c.fillRect(Math.round(m) - 4, Math.round(m) - 4, 8, 8);
  c.fillRect(Math.round(kx) - 6, Math.round(ky) - 6, 12, 12);
  c.fillStyle = C.paper;
  c.fillRect(Math.round(kx) - 3, Math.round(ky) - 3, 6, 6);
  oneBit(c);
}
let crankLast: number | null = null;
const crankAngle = (e: PointerEvent) => {
  const r = crank.getBoundingClientRect();
  return Math.atan2(e.clientY - r.top - r.height / 2, e.clientX - r.left - r.width / 2);
};
crank.addEventListener("pointerdown", (e) => {
  crankLast = crankAngle(e);
  crank.setPointerCapture(e.pointerId);
});
crank.addEventListener("pointermove", (e) => {
  if (crankLast === null) return;
  const a = crankAngle(e);
  let d = a - crankLast;
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d < -Math.PI) d += 2 * Math.PI;
  crankLast = a;
  setFs(state.fs * 2 ** (d / (2 * Math.PI)));
});
crank.addEventListener("pointerup", () => (crankLast = null));
crank.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    setFs(state.fs * 2 ** (-e.deltaY / 1200));
  },
  { passive: false },
);

// Barrido de fs alrededor de 2W.
const sweepBtn = $("sweep");
let sweeping = false;
let sweepT0 = 0;
let sweepBase = 1;
function sweepFrame(now: number) {
  if (!sweeping) return;
  const ph = ((now - sweepT0) / 9000) % 1;
  const lo = Math.log(0.3 * sweepBase);
  const hi = Math.log(2.4 * sweepBase);
  setFs(Math.exp(hi - (hi - lo) * (0.5 - 0.5 * Math.cos(2 * Math.PI * ph))));
  requestAnimationFrame(sweepFrame);
}
function toggleSweep() {
  sweeping = !sweeping;
  sweepBtn.classList.toggle("active", sweeping);
  sweepBtn.innerHTML = sweeping
    ? '<svg viewBox="0 0 16 16"><path d="M4 3h3v10H4zM9 3h3v10H9z"/></svg>'
    : '<svg viewBox="0 0 16 16"><path d="M4 2h2v12H4zM6 4h2v8H6zM8 6h2v4H8zM10 7h2v2h-2z"/></svg>';
  if (sweeping) {
    sweepBase = 2 * bandEff();
    sweepT0 = performance.now();
    requestAnimationFrame(sweepFrame);
  }
}
sweepBtn.onclick = toggleSweep;

// Audio
const playBtn = (id: string, rec: boolean) => {
  const b = $(id);
  b.onclick = () => {
    b.classList.add("active");
    play(built.f, rec ? state.fs : null, state.method, () => b.classList.remove("active"));
  };
};
playBtn("play-orig", false);
playBtn("play-rec", true);

// Tiradores ±fs/2 en el espectro.
let hoverHandle: -1 | 0 | 1 = 0;
let dragging = false;
const cvf = pf.canvas;
const handleAt = (x: number): -1 | 0 | 1 => {
  if (Math.abs(x - pf.X(state.fs / 2)) < 12) return 1;
  if (Math.abs(x - pf.X(-state.fs / 2)) < 12) return -1;
  return 0;
};
const localX = (e: PointerEvent) => e.clientX - cvf.getBoundingClientRect().left;
cvf.addEventListener("pointerdown", (e) => {
  if (handleAt(localX(e)) === 0) return;
  dragging = true;
  cvf.setPointerCapture(e.pointerId);
});
cvf.addEventListener("pointermove", (e) => {
  const x = localX(e);
  if (dragging) {
    setFs(2 * Math.abs(pf.invX(x)));
    return;
  }
  const h = handleAt(x);
  cvf.style.cursor = h ? "ew-resize" : "default";
  if (h !== hoverHandle) {
    hoverHandle = h;
    invalidate();
  }
});
cvf.addEventListener("pointerup", () => (dragging = false));
cvf.addEventListener("pointerleave", () => {
  if (!dragging && hoverHandle) {
    hoverHandle = 0;
    invalidate();
  }
});

// Rueda: zoom en cada eje.
pt.canvas.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    state.tv = clamp(state.tv * Math.exp(e.deltaY * 0.0015), 0.05, 30);
    invalidate();
  },
  { passive: false },
);
cvf.addEventListener(
  "wheel",
  (e) => {
    e.preventDefault();
    state.fv = clamp(state.fv * Math.exp(e.deltaY * 0.0015), 1, 128);
    invalidate();
  },
  { passive: false },
);

// Teclado: ← → cambian fs; espacio, barrido.
window.addEventListener("keydown", (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === "TEXTAREA" || tag === "INPUT") return;
  const k = e.shiftKey ? 1.1 : 1.01;
  if (e.key === "ArrowRight") setFs(state.fs * k);
  else if (e.key === "ArrowLeft") setFs(state.fs / k);
  else if (e.key === " ") toggleSweep();
  else return;
  e.preventDefault();
});

// ── Estado en la URL ──
let hashTimer = 0;
function saveHash() {
  clearTimeout(hashTimer);
  hashTimer = window.setTimeout(() => {
    const q = new URLSearchParams();
    q.set("s", state.sig);
    q.set("fs", fmt(state.fs, 3));
    q.set("m", state.method);
    q.set("t", fmt(state.tv, 3));
    q.set("v", fmt(state.fv, 2));
    if (state.flayers.log) q.set("db", "1");
    const def = current();
    if (def.id === "expr") q.set("e", state.expr);
    else for (const pd of def.params) q.set(pd.key, String(state.params[def.id][pd.key]));
    history.replaceState(null, "", "#" + q.toString());
  }, 250);
}

function loadHash() {
  const q = new URLSearchParams(location.hash.slice(1));
  const s = q.get("s");
  if (!s || !ALL.some((d) => d.id === s)) return false;
  state.sig = s;
  const def = current();
  for (const pd of def.params) {
    const v = q.get(pd.key);
    if (v !== null && Number.isFinite(+v)) state.params[def.id][pd.key] = clamp(+v, pd.min, pd.max);
  }
  if (q.get("e")) state.expr = q.get("e")!;
  const num = (k: string, d: number) => (Number.isFinite(+(q.get(k) ?? NaN)) ? +q.get(k)! : d);
  state.fs = clamp(num("fs", state.fs), FS_MIN, FS_MAX);
  state.tv = num("t", def.view);
  if (q.get("db") === "1") state.flayers.log = true;
  const m = q.get("m");
  if (m === "sinc" || m === "lin" || m === "zoh") state.method = m;
  rebuild();
  state.fv = num("v", clamp(Math.max(2.5 * bandEff(), 1.6 * state.fs), 2, 128));
  return true;
}

// ── Arranque ──
buildAtlas();
if (loadHash()) {
  buildParams();
  refreshAtlas(true);
} else {
  selectSignal(state.sig);
}
syncMethod();
initToggles();

const ro = new ResizeObserver(() => {
  pt.resize();
  pf.resize();
  refreshAtlas(true);
  invalidate();
});
ro.observe(pt.canvas);
ro.observe(pf.canvas);
