# muestreo

Playground del teorema de muestreo de Nyquist–Shannon, compañero de
[`analisis-funcional/trabajo-shannon.typ`](../analisis-funcional/trabajo-shannon.typ).

```sh
npm install
npm run dev      # http://localhost:4321
npm run build    # sitio estático en dist/
```

Astro sin framework de interfaz: TypeScript y Canvas 2D.

- `src/lib/signals.ts`: atlas de señales, con su espectro exacto cuando se conoce.
- `src/lib/dsp.ts`: FFT, espectro numérico, muestreo y reconstrucción (sinc, lineal, escalón).
- `src/lib/plot.ts`: lienzo, escalas y ejes.
- `src/lib/audio.ts`: reproducción con las frecuencias escaladas ×110.
- `src/scripts/app.ts`: estado, dibujo e interacción. El estado se guarda en la URL.

Atajos: ← → cambian f_s (con ⇧, más rápido); espacio, barrido; rueda, zoom en cada panel;
los tiradores ±f_s/2 del espectro se arrastran.
