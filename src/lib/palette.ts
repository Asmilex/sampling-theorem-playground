// La paleta. Único sitio donde se definen colores: todo lo demás se calcula a partir de aquí
// (variables CSS de la página, tramados de la interfaz, favicon, lienzos y el shader de
// tramado, que cuantiza cada píxel a papel + una de las tres tintas).
//
// Formato: hexadecimal, #rgb o #rrggbb. Las tres tintas (ink, f, F) deben distinguirse
// bien entre sí y del papel: el shader asigna cada píxel a la que mejor lo explica.

const THEMES = {
  /** Papel y tinta, como el editor Pulp. */
  light: {
    /** Fondo de la página, fuera de las ventanas. */
    bg: "#e4e1d9",
    /** Fondo de ventanas y lienzos. */
    paper: "#f2f0ea",
    /** Texto, bordes, ejes y todo lo que no es la señal ni su transformada. */
    ink: "#1c1b18",
    /** La señal f(t). */
    f: "#ff5b14",
    /** Su transformada F(ν). */
    F: "#1f5cff",
  },
  /** Invertido: pantalla oscura, como un analizador de espectro antiguo. */
  dark: {
    bg: "#2b2a26",
    paper: "#11110f",
    ink: "#e6e3d8",
    f: "#ff6a26",
    F: "#4d8dff",
  },
} as const;

/** Tema activo: cámbialo aquí. */
const ACTIVE: keyof typeof THEMES = "light";

export const PALETTE = THEMES[ACTIVE];

export type Tone = keyof typeof PALETTE;

/** Componentes RGB en 0–255. */
export function rgb(hex: string): [number, number, number] {
  let h = hex.trim().replace(/^#/, "");
  if (h.length === 3) h = [...h].map((c) => c + c).join("");
  if (!/^[0-9a-f]{6}$/i.test(h)) throw new Error(`Color no válido en la paleta: ${hex}`);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

/** El color con transparencia; en los lienzos, el shader lo convierte en tramado. */
export const alpha = (hex: string, a: number) => `rgba(${rgb(hex).join(",")},${a})`;

// ── Derivados para la página (se generan al compilar, en index.astro) ──

const svgUri = (svg: string) => `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;

/** Patrón de 1 bit: '#' es tinta, '.' es transparente. */
function dots(rows: string[], color: string) {
  const rects = rows
    .flatMap((r, y) => [...r].map((ch, x) => (ch === "#" ? `<rect x='${x}' y='${y}' width='1' height='1'/>` : "")))
    .join("");
  return svgUri(
    `<svg xmlns='http://www.w3.org/2000/svg' width='${rows[0].length}' height='${rows.length}' fill='${color}' shape-rendering='crispEdges'>${rects}</svg>`,
  );
}

/** Bloque :root con la paleta y sus derivados, para inyectarlo en <head>. */
export function cssVars() {
  const vars: Record<string, string> = {
    ...Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [`--${k}`, v])),
    "--d25": dots(["#.", ".."], PALETTE.ink),
    "--d12": dots(["#...", "....", "..#.", "...."], PALETTE.ink),
  };
  return `:root{${Object.entries(vars)
    .map(([k, v]) => `${k}:${v}`)
    .join(";")}}`;
}

/** Favicon: una señal muestreada en el color de f. */
export function favicon() {
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><path d='M1 8h2V3h2v10h2V6h2v4h2V5h2v6h2' fill='none' stroke='${PALETTE.f}' stroke-width='1.6'/></svg>`,
  )}`;
}
