// Lienzo con escalas lineales y ejes discretos. Sin dependencias.

import { dither } from "./dither";

// Paleta de cuatro tintas. Todo es papel o tinta salvo la señal (naranja) y su transformada
// (azul, el complementario). El shader de dither.ts cuantiza cada lienzo a esta paleta.
export const PALETTE = {
  paper: "#f2f0ea",
  ink: "#1c1b18",
  f: "#ff5b14",
  F: "#1f5cff",
} as const;

export const C = {
  ink: PALETTE.ink,
  paper: PALETTE.paper,
  f: PALETTE.f,
  F: PALETTE.F,
  mute: PALETTE.ink,
  grid: "rgba(28,27,24,0.45)",
  axis: PALETTE.ink,
};

/** Color con transparencia: el shader lo convierte en tramado de esa densidad. */
export const alpha = (hex: string, a: number) =>
  `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(",")},${a})`;

/** Patrones de tramado: '#' es tinta y '.' es papel. */
export const DITHER = {
  d12: ["#...", "....", "..#.", "...."],
  d25: ["#.", ".."],
  d50: ["#.", ".#"],
  d50b: [".#", "#."],
  d75: ["##", "#."],
  hatch: ["#...", ".#..", "..#.", "...#"],
  vline: ["#.", "#."],
} as const;

export function pattern(ctx: CanvasRenderingContext2D, rows: readonly string[]) {
  const cv = document.createElement("canvas");
  cv.width = rows[0].length;
  cv.height = rows.length;
  const c = cv.getContext("2d")!;
  rows.forEach((r, y) => [...r].forEach((ch, x) => ch === "#" && c.fillRect(x, y, 1, 1)));
  return ctx.createPattern(cv, "repeat")!;
}

export const FONT = '11px "Departure Mono", ui-monospace, monospace';

export function niceTicks(a: number, b: number, target = 7) {
  const span = b - a;
  if (!(span > 0)) return [a];
  const raw = span / target;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const norm = raw / mag;
  const step = (norm < 1.5 ? 1 : norm < 3.5 ? 2 : norm < 7.5 ? 5 : 10) * mag;
  const out: number[] = [];
  for (let v = Math.ceil(a / step) * step; v <= b + step * 1e-9; v += step) out.push(Math.abs(v) < step * 1e-9 ? 0 : v);
  return out;
}

export const fmt = (v: number, d = 2) => {
  if (!Number.isFinite(v)) return "∞";
  const s = v.toFixed(d);
  return s.includes(".") ? s.replace(/\.?0+$/, "") : s;
};

export class Plot {
  ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  pad = { l: 40, r: 14, t: 14, b: 24 };
  x0 = 0;
  x1 = 1;
  y0 = 0;
  y1 = 1;

  constructor(public canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
  }

  /** Ajusta el lienzo al contenedor, redondeando a píxeles enteros. */
  resize() {
    const r = this.canvas.parentElement!.getBoundingClientRect();
    this.w = Math.floor(r.width);
    this.h = Math.floor(r.height);
    this.canvas.width = this.w;
    this.canvas.height = this.h;
    this.canvas.style.width = `${this.w}px`;
    this.canvas.style.height = `${this.h}px`;
    // Si el contenedor cae en medio píxel, se compensa para que cada píxel del lienzo
    // coincida con uno de la pantalla y el tramado no se remuestree.
    const dpr = window.devicePixelRatio || 1;
    const snap = (v: number) => Math.round(v * dpr) / dpr - v;
    this.canvas.style.left = `${snap(r.left)}px`;
    this.canvas.style.top = `${snap(r.top)}px`;
  }

  domain(x0: number, x1: number, y0: number, y1: number) {
    Object.assign(this, { x0, x1, y0, y1 });
  }

  get left() { return this.pad.l; }
  get right() { return this.w - this.pad.r; }
  get top() { return this.pad.t; }
  get bottom() { return this.h - this.pad.b; }

  X = (v: number) => this.left + ((v - this.x0) / (this.x1 - this.x0)) * (this.right - this.left);
  Y = (v: number) => this.bottom - ((v - this.y0) / (this.y1 - this.y0)) * (this.bottom - this.top);
  invX = (px: number) => this.x0 + ((px - this.left) / (this.right - this.left)) * (this.x1 - this.x0);

  clear() {
    this.ctx.fillStyle = C.paper;
    this.ctx.fillRect(0, 0, this.w, this.h);
  }

  /** Cuantiza el fotograma a la paleta con tramado de Bayer. */
  flush() {
    dither(this.canvas);
  }

  clipPlot() {
    const c = this.ctx;
    c.beginPath();
    c.rect(this.left, this.top - 6, this.right - this.left, this.bottom - this.top + 6);
    c.clip();
  }

  grid(opts: { xUnit?: string; yTicks?: boolean } = {}) {
    const c = this.ctx;
    c.save();
    c.font = FONT;
    c.lineWidth = 1;
    const xt = niceTicks(this.x0, this.x1, Math.max(4, Math.floor((this.right - this.left) / 80)));
    c.strokeStyle = C.grid;
    c.fillStyle = C.mute;
    c.setLineDash([1, 3]);
    c.textAlign = "center";
    c.textBaseline = "top";
    const unitW = opts.xUnit ? c.measureText(opts.xUnit).width + 14 : 0;
    for (const v of xt) {
      const x = Math.round(this.X(v)) + 0.5;
      c.beginPath();
      c.moveTo(x, this.top);
      c.lineTo(x, this.bottom);
      c.stroke();
      const label = fmt(v);
      // Sin etiqueta si pisaría la unidad, al final del eje.
      if (x + c.measureText(label).width / 2 > this.right - unitW) continue;
      c.fillText(label, Math.round(x), this.bottom + 6);
    }
    if (opts.xUnit) {
      c.textAlign = "right";
      c.fillText(opts.xUnit, this.right, this.bottom + 6 + 0);
    }
    if (opts.yTicks) {
      const yt = niceTicks(this.y0, this.y1, Math.max(3, Math.floor((this.bottom - this.top) / 50)));
      c.textAlign = "right";
      c.textBaseline = "middle";
      for (const v of yt) {
        const y = Math.round(this.Y(v)) + 0.5;
        c.beginPath();
        c.moveTo(this.left, y);
        c.lineTo(this.right, y);
        c.stroke();
        c.fillText(fmt(v), this.left - 8, Math.round(y));
      }
    }
    c.setLineDash([]);
    // Eje horizontal en y = 0 (o en el borde inferior).
    const y0 = this.y0 <= 0 && this.y1 >= 0 ? Math.round(this.Y(0)) + 0.5 : Math.round(this.bottom) + 0.5;
    c.strokeStyle = C.axis;
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(this.left, Math.round(y0));
    c.lineTo(this.right, Math.round(y0));
    c.stroke();
    c.restore();
  }

  path(xs: ArrayLike<number>, ys: ArrayLike<number>) {
    const c = this.ctx;
    c.beginPath();
    for (let i = 0; i < xs.length; i++) {
      const x = this.X(xs[i]);
      const y = this.Y(ys[i]);
      i ? c.lineTo(x, y) : c.moveTo(x, y);
    }
  }

  /** Área entre la curva y la línea base. */
  area(xs: ArrayLike<number>, ys: ArrayLike<number>, base = 0) {
    const c = this.ctx;
    c.beginPath();
    c.moveTo(this.X(xs[0]), this.Y(base));
    for (let i = 0; i < xs.length; i++) c.lineTo(this.X(xs[i]), this.Y(ys[i]));
    c.lineTo(this.X(xs[xs.length - 1]), this.Y(base));
    c.closePath();
  }
}
