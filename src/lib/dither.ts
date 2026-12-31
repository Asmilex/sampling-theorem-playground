// Cuantización a paleta con tramado ordenado (Bayer 8×8), en un shader de WebGL.
// Idea de https://blog.maximeheckel.com/posts/the-art-of-dithering-and-retro-shading-web/:
// se dibuja con transparencias y antialiasing normales, y cada píxel se reduce al color
// de la paleta que mejor lo explica como mezcla con el papel; la proporción de la mezcla
// se compara con el umbral de Bayer. Los rellenos translúcidos salen tramados y los
// bordes de las líneas, pixelados.
//
// Un único contexto WebGL compartido: dither(canvas) lee el lienzo 2D, lo procesa en la
// GPU y lo vuelve a pintar encima.

import { PALETTE } from "./plot";

const VERT = `
attribute vec2 p;
varying vec2 uv;
void main() {
  uv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

const FRAG = `
precision highp float;
varying vec2 uv;
uniform sampler2D src;
uniform vec3 paper;
uniform vec3 ink[3];

// Bayer recursivo: 2×2 → 4×4 → 8×8, valores en [0, 1).
// mod antes de operar: con coordenadas grandes, a.y² se saldría del rango de float16.
float bayer2(vec2 a) { a = mod(floor(a), 2.0); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }
float bayer8(vec2 a) { return bayer4(0.5 * a) * 0.25 + bayer2(a); }

void main() {
  vec3 c = texture2D(src, uv).rgb;
  vec3 best = paper;
  float bestT = 0.0;
  float bestErr = 1e9;
  for (int i = 0; i < 3; i++) {
    vec3 d = ink[i] - paper;
    float t = clamp(dot(c - paper, d) / dot(d, d), 0.0, 1.0);
    float err = length(c - (paper + t * d));
    if (err < bestErr) { bestErr = err; bestT = t; best = ink[i]; }
  }
  // Celdas de 2×2 px: con 1 px el ojo mezcla el patrón y el color se pierde.
  float th = bayer8(floor(gl_FragCoord.xy / 2.0)) + 0.5 / 64.0;
  gl_FragColor = vec4(bestT > th ? best : paper, 1.0);
}`;

let gl: WebGLRenderingContext | null = null;
let ok = true;

function init() {
  const cv = document.createElement("canvas");
  gl = cv.getContext("webgl", { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) return (ok = false);
  const sh = (type: number, src: string) => {
    const s = gl!.createShader(type)!;
    gl!.shaderSource(s, src);
    gl!.compileShader(s);
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return (ok = false);
  gl.useProgram(prog);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  for (const [k, v] of [
    [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
    [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
    [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
    [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
  ])
    gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  gl.uniform3fv(gl.getUniformLocation(prog, "paper"), rgb(PALETTE.paper));
  gl.uniform3fv(gl.getUniformLocation(prog, "ink"), [...rgb(PALETTE.ink), ...rgb(PALETTE.f), ...rgb(PALETTE.F)]);
  return true;
}

/** Cuantiza y trama el lienzo 2D in situ. Sin WebGL, lo deja como está. */
export function dither(canvas: HTMLCanvasElement) {
  if (!ok || !canvas.width || !canvas.height) return;
  if (!gl && !init()) return;
  const g = gl!;
  if (g.canvas.width !== canvas.width || g.canvas.height !== canvas.height) {
    g.canvas.width = canvas.width;
    g.canvas.height = canvas.height;
    g.viewport(0, 0, canvas.width, canvas.height);
  }
  g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, canvas);
  g.drawArrays(g.TRIANGLE_STRIP, 0, 4);
  canvas.getContext("2d")!.drawImage(g.canvas as HTMLCanvasElement, 0, 0);
}
