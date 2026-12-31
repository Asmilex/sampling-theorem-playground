// Lienzo con escalas lineales y ejes discretos. Sin dependencias.

// Pantalla de 1 bit, como la de Playdate: se dibuja en negro sobre blanco y al final
// cada píxel se umbraliza y se pinta con uno de los dos tonos de la LCD.
export const LCD = { dark: [49, 47, 40], light: [177, 174, 167] } as const;

export const C = {
  ink: "#000",
  paper: "#fff",
  mute: "#000",
  grid: "#000",
  axis: "#000",
  blue: "#000",
  red: "#000",
  orange: "#000",
  lilac: "#000",
  green: "#000",
  band: "#000",
};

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

// Colores empaquetados en RGBA little-endian (0xAABBGGRR) para escribir un píxel de una vez.
const pack = ([r, g, b]: readonly number[]) => (0xff << 24) | (b << 16) | (g << 8) | r;
const DARK = pack(LCD.dark) >>> 0;
const LIGHT = pack(LCD.light) >>> 0;

/** Umbraliza el lienzo a dos tonos. invert: tinta clara sobre fondo oscuro. */
export function oneBit(ctx: CanvasRenderingContext2D, invert = false) {
  const { width, height } = ctx.canvas;
  if (!width || !height) return;
  const img = ctx.getImageData(0, 0, width, height);
  const px = new Uint32Array(img.data.buffer);
  const ink = invert ? LIGHT : DARK;
  const paper = invert ? DARK : LIGHT;
  for (let i = 0; i < px.length; i++) {
    const v = px[i];
    // Píxel opaco y más oscuro que el gris medio (suma de canales < 384) = tinta.
    const sum = (v & 0xff) + ((v >>> 8) & 0xff) + ((v >>> 16) & 0xff);
    px[i] = v >>> 24 > 127 && sum < 384 ? ink : paper;
  }
  ctx.putImageData(img, 0, 0);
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

  resize() {
    const r = this.canvas.getBoundingClientRect();
    this.w = Math.round(r.width);
    this.h = Math.round(r.height);
    this.canvas.width = this.w;
    this.canvas.height = this.h;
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

  /** La conversión a 1 bit la hace el filtro CSS #onebit, en la GPU. */
  flush() {}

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
