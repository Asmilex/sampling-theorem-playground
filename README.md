# muestreo

Playground del teorema de muestreo de Nyquist–Shannon, compañero de
[`analisis-funcional/trabajo-shannon.typ`](../analisis-funcional/trabajo-shannon.typ).

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # sitio estático en dist/
```

Astro sin framework de interfaz: TypeScript y Canvas 2D. Ventanas al estilo de Pulp, el
editor de Playdate, en papel y tinta; el color se reserva para la señal (naranja) y su
transformada (azul). Los lienzos pasan por un shader WebGL (`src/lib/dither.ts`) que cuantiza
a esa paleta con tramado de Bayer 8×8, siguiendo
[The Art of Dithering](https://blog.maximeheckel.com/posts/the-art-of-dithering-and-retro-shading-web/):
lo translúcido sale tramado. Fuente: Departure Mono, instalada en el sistema.

- `src/lib/palette.ts`: **la paleta**, único sitio con colores. De ahí salen las variables CSS,
  los tramados de la interfaz, el favicon, los lienzos y las tintas del shader.
- `src/lib/signals.ts`: atlas de señales, con su espectro exacto cuando se conoce.
- `src/lib/dsp.ts`: FFT, espectro numérico, muestreo y reconstrucción (sinc, lineal, escalón).
- `src/lib/plot.ts`: lienzo, escalas y ejes.
- `src/lib/dither.ts`: shader de cuantización a la paleta con tramado de Bayer.
- `src/lib/audio.ts`: reproducción con las frecuencias escaladas ×110.
- `src/scripts/app.ts`: estado, dibujo e interacción. El estado se guarda en la URL.

Atajos: ← → cambian f_s (con ⇧, más rápido); espacio, barrido; rueda, zoom en cada panel;
los tiradores ±f_s/2 del espectro se arrastran; la manivela duplica f_s en cada vuelta.
