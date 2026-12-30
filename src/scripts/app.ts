import { SIGNALS, EXPR_SIGNAL, DEFAULT_EXPR, compileExpr, type SignalDef, type Spectrum, type Built } from "../lib/signals";
import { numericSpectrum, spectrumExtent, takeSamples, reconstruct, K_SINC, type Method } from "../lib/dsp";
import { Plot, C, FONT, fmt } from "../lib/plot";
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
    c.fillStyle = "rgba(210,58,47,0.16)";
    c.fill();
  }

  const nA = Math.ceil(-tv * fs);
  const nB = Math.floor(tv * fs);
  const count = nB - nA + 1;

  if (state.layers.atoms && state.method === "sinc" && count <= 160) {
    c.strokeStyle = "rgba(142,107,191,0.45)";
    c.lineWidth = 1;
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
  }

  if (state.layers.orig) {
    p.path(ts, ys);
    c.strokeStyle = C.blue;
    c.lineWidth = state.layers.recon ? 1.4 : 1.8;
    c.stroke();
  }

  if (state.layers.recon) {
    p.path(ts, rs);
    c.strokeStyle = C.orange;
    c.lineWidth = 2;
    c.setLineDash(state.layers.orig ? [6, 4] : []);
    c.stroke();
    c.setLineDash([]);
  }

  if (state.layers.samples && count > 0) {
    const y0 = p.Y(0);
    const dense = count > 260;
    c.strokeStyle = C.red;
    c.fillStyle = C.red;
    c.lineWidth = 1.2;
    for (let n = nA; n <= nB; n++) {
      const v = S.v[n - S.n0];
      const x = p.X(n / fs);
      const y = p.Y(v);
      if (!dense) {
        c.beginPath();
        c.moveTo(x, y0);
        c.lineTo(x, y);
        c.stroke();
      }
      c.beginPath();
      c.arc(x, y, dense ? 1.4 : 3, 0, 2 * Math.PI);
      c.fill();
    }
  }
  c.restore();
}

function drawFreq() {
  const p = pf;
  const c = p.ctx;
  const { fs, fv } = state;
  p.clear();
  if (p.w === 0) return;
  p.domain(-fv, fv, 0, 1.12);

  const xa = p.X(-fs / 2);
  const xb = p.X(fs / 2);

  // Banda de Nyquist [-fs/2, fs/2].
  c.save();
  p.clipPlot();
  c.fillStyle = C.band;
  c.fillRect(xa, p.top - 6, xb - xa, p.bottom - p.top + 6);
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
        c.fillStyle = "rgba(142,107,191,0.14)";
        c.fill();
        p.path(nus, y);
        c.strokeStyle = "rgba(142,107,191,0.6)";
        c.lineWidth = 1;
        c.stroke();
      }
    }
    const y0 = copy(0);
    p.area(nus, y0);
    c.fillStyle = "rgba(31,111,178,0.26)";
    c.fill();
    p.path(nus, y0);
    c.strokeStyle = C.blue;
    c.lineWidth = 1.6;
    c.stroke();

    if (state.flayers.alias) {
      c.save();
      c.beginPath();
      c.rect(xa, 0, xb - xa, p.h);
      c.clip();
      for (const y of copies) {
        p.area(nus, y);
        c.fillStyle = "rgba(210,58,47,0.42)";
        c.fill();
        p.path(nus, y);
        c.strokeStyle = C.red;
        c.lineWidth = 1.2;
        c.stroke();
      }
      c.restore();
    }
  } else {
    const yBase = p.Y(0);
    const stem = (nu: number, a: number, color: string, w = 2) => {
      const x = p.X(nu);
      const y = p.Y(a);
      c.strokeStyle = color;
      c.fillStyle = color;
      c.lineWidth = w;
      c.beginPath();
      c.moveTo(x, yBase);
      c.lineTo(x, y);
      c.stroke();
      c.beginPath();
      c.arc(x, y, 3.2, 0, 2 * Math.PI);
      c.fill();
    };
    for (const l of spec.lines) {
      const a = tr(l.a / ext.max);
      for (const sgn of l.f === 0 ? [1] : [1, -1]) {
        for (let k = kmin; k <= kmax; k++) {
          const nu = sgn * l.f + k * fs;
          if (Math.abs(nu) > fv) continue;
          if (k === 0) {
            stem(nu, a, inBand(nu) ? C.blue : "rgba(31,111,178,0.35)");
          } else if (inBand(nu) && state.flayers.alias) {
            stem(nu, a, C.red);
          } else if (state.flayers.copies) {
            stem(nu, a, "rgba(142,107,191,0.55)", 1.4);
          }
        }
      }
    }
  }

  // Fuera de la banda: lo que el filtro paso bajo descarta.
  c.fillStyle = "rgba(255,255,255,0.45)";
  c.fillRect(p.left, p.top - 6, xa - p.left, p.bottom - p.top + 6);
  c.fillRect(xb, p.top - 6, p.right - xb, p.bottom - p.top + 6);
  c.restore();

  // Marcas: ±W y ±fs/2 con tiradores.
  c.save();
  c.font = FONT;
  c.textAlign = "center";
  c.textBaseline = "bottom";
  if (built.band !== null) {
    c.strokeStyle = C.blue;
    c.fillStyle = C.blue;
    c.setLineDash([3, 3]);
    c.lineWidth = 1;
    for (const s of [-1, 1]) {
      const x = Math.round(p.X(s * built.band)) + 0.5;
      if (x < p.left || x > p.right) continue;
      c.beginPath();
      c.moveTo(x, p.top);
      c.lineTo(x, p.bottom);
      c.stroke();
    }
    c.setLineDash([]);
  }
  for (const [s, x] of [[-1, xa], [1, xb]] as const) {
    if (x < p.left - 1 || x > p.right + 1) continue;
    c.strokeStyle = C.red;
    c.lineWidth = 1.4;
    c.beginPath();
    c.moveTo(x, p.top - 4);
    c.lineTo(x, p.bottom);
    c.stroke();
    c.fillStyle = C.red;
    c.beginPath();
    c.arc(x, p.top - 4, hoverHandle === s ? 6 : 4.5, 0, 2 * Math.PI);
    c.fill();
    c.fillText(s < 0 ? "−fs/2" : "fs/2", x, p.top - 12);
  }
  c.restore();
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
    `<span>T<sub>s</sub><b>${fmt(1 / state.fs, 3)} s</b></span>` +
    `<span>f<sub>s</sub>/2<b>${fmt(state.fs / 2)} Hz</b></span>` +
    `<span>2W<b>${W === null ? "∞" : fmt(need) + " Hz"}</b></span>` +
    `<span>ε<b>${fmt(100 * lastErr, lastErr < 0.01 ? 2 : 1)} %</b></span>`;
  if (W === null) {
    chip.className = "chip inf";
    chip.textContent = "banda ∞";
  } else {
    const strict = spec.kind === "lines";
    const ok = strict ? state.fs > need + 1e-9 : state.fs >= need - 1e-9;
    chip.className = ok ? "chip ok" : "chip alias";
    chip.textContent = ok ? "fs ≥ 2W" : "aliasing";
  }
  fsOut.textContent = fmt(state.fs, state.fs < 10 ? 2 : 1);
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
  const dpr = window.devicePixelRatio || 1;
  cv.width = Math.round(r.width * dpr);
  cv.height = Math.round(r.height * dpr);
  const c = cv.getContext("2d")!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  let f: (t: number) => number;
  if (def.id === state.sig) f = built.f;
  else if (def.id === "expr") f = compileExpr(state.expr) ?? (() => 0);
  else f = def.make(state.params[def.id]).f;
  const n = Math.round(r.width);
  const ys = Array.from({ length: n + 1 }, (_, i) => f(-def.view + (2 * def.view * i) / n));
  const lo = Math.min(...ys, 0);
  const hi = Math.max(...ys, 0);
  const sy = (v: number) => r.height - 2 - ((v - lo) / (hi - lo || 1)) * (r.height - 4);
  c.strokeStyle = C.axis;
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(0, Math.round(sy(0)) + 0.5);
  c.lineTo(r.width, Math.round(sy(0)) + 0.5);
  c.stroke();
  c.strokeStyle = def.id === state.sig ? C.blue : C.ink;
  c.lineWidth = 1.3;
  c.beginPath();
  ys.forEach((v, i) => (i ? c.lineTo(i, sy(v)) : c.moveTo(i, sy(v))));
  c.stroke();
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
      dice.title = "aleatoria";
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
  ["recon", "f̃", C.orange],
  ["atoms", "sinc", C.lilac],
  ["error", "f − f̃", "rgba(210,58,47,0.5)"],
]);
buildToggles($("flayers"), state.flayers, [
  ["copies", "copias", C.lilac],
  ["alias", "aliasing", C.red],
  ["log", "dB", C.ink],
]);
};

const methodEl = $("method");
for (const [m, label] of [["sinc", "sinc"], ["lin", "lineal"], ["zoh", "escalón"]] as [Method, string][]) {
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
    : '<svg viewBox="0 0 16 16"><path d="M3 2.5v11l10-5.5z"/></svg>';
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
