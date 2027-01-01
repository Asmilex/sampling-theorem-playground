# Nyquist–Shannon sampling theorem playground

A playground for experimenting with the Nyquist-Shannon sampling theorem, built as a companion for my work on the subject (see [mimec/analisis-funcional](https://tangled.org/asmilex.casa/mimec/blob/main/analisis-funcional/trabajo-shannon.pdf)). 
It allows us to choose from a variety of signals, change the sampling rate, observing when aliasing occurs, seeing the effects on the Fourier transform of the functions, among other things.

```sh
npm install
npm run dev      # http://localhost:4321/sampling-theorem-playground/
npm run build    # static site in dist/
```

The design is inspired by [Playdate](https://play.date/)'s UI, with hints of interfaces from osciloscopes and a dithering effect on the graphs infered by [Maxime Heckel](https://blog.maximeheckel.com/posts/the-art-of-dithering-and-retro-shading-web/).
Typeset on [Departure Mono](https://departuremono.com/).

Spare yourself the trouble of looking at the implementation because I haven't and neither should you 
— this is just a quick & dirty prototype!
