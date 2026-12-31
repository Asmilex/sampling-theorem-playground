# Nyquist–Shannon sampling theorem playground

Interactive playground for the Nyquist–Shannon sampling theorem: pick a signal, change the
sampling rate and watch the samples, the reconstruction and the periodised spectrum, with
aliasing highlighted. Live at <https://asmilex.casa/sampling-theorem-playground/>.

Companion to a course essay on the Whittaker–Shannon–Kotel'nikov theorem (MIMEC, Análisis
Funcional y de Fourier).

```sh
npm install
npm run dev      # http://localhost:4321/sampling-theorem-playground/
npm run build    # static site in dist/
```

Astro with no UI framework: TypeScript and Canvas 2D. Pulp-style windows (Playdate's editor)
in paper and ink; colour is reserved for the signal (orange) and its transform (blue). Canvases
go through a WebGL shader (`src/lib/dither.ts`) that quantises to the palette with 8×8 Bayer
dithering, after [The Art of Dithering](https://blog.maximeheckel.com/posts/the-art-of-dithering-and-retro-shading-web/).

- `src/lib/palette.ts`: **the palette**, the only place with colours. CSS variables, UI
  patterns, favicon, canvases and shader inks all derive from it. Light and dark themes.
- `src/lib/signals.ts`: signal atlas, with exact spectra when known.
- `src/lib/dsp.ts`: FFT, numerical spectrum, sampling and reconstruction (sinc, linear, hold).
- `src/lib/plot.ts`: canvas, scales and axes.
- `src/lib/dither.ts`: palette quantisation with Bayer dithering.
- `src/lib/audio.ts`: playback with frequencies scaled ×110.
- `src/scripts/app.ts`: state, drawing and interaction. State lives in the URL.

Shortcuts: ← → change f_s (faster with ⇧); space, sweep; wheel, zoom in each panel; drag the
±f_s/2 handles in the spectrum; the crank doubles f_s per turn.

Font: [Departure Mono](https://departuremono.com/) by Helena Zhang, SIL Open Font License
(`public/fonts/DepartureMono-LICENSE.txt`).
