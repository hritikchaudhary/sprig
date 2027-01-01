# Artwork and third-party notices

## Journal artwork and fonts

The Sprig project created its [botanical mark](public/sprig.svg), [decorative still life](app/images/still-life.webp) and nine sample plant images with AI. The [documentation screenshots](README.md#screenshots) show these sample images in a fictional garden. The sample photo sheet is excluded from the application. Gardeners supply their own photos.

The bundled [DM Sans](app/fonts/dm-sans.txt) and [Fraunces](app/fonts/fraunces.txt) fonts are distributed under the SIL Open Font License 1.1. The linked files include the original notices and terms. Sprig serves the five typefaces locally in WOFF2 format. The conversion preserves the original glyphs, spacing and names.

## Potted plant icon

The potted plant is [Twemoji U+1FAB4, version 14.0.2](https://github.com/twitter/twemoji/blob/v14.0.2/assets/svg/1fab4.svg), © Twitter, Inc. and other contributors. The [graphics license](https://github.com/twitter/twemoji/blob/v14.0.2/LICENSE-GRAPHICS) is [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).

The original SVG is checked in as [scripts/twemoji-1fab4.svg](scripts/twemoji-1fab4.svg). [The icon builder](scripts/build-icons.ts) scales it to about 72% of the canvas, centers it on a pale green rounded square and embeds it in `public/icon.svg`. It also rasterizes the composition for `public/icon-192.png`, `public/icon-512.png`, `public/apple-touch-icon.png`, `public/favicon-16.png` and `public/favicon-32.png`. Keep the artwork credit and license link when redistributing these files. Run `node --import tsx scripts/build-icons.ts` to rebuild them offline.

## Next.js starter favicon

The existing `app/favicon.ico` comes from the [Next.js app template](https://github.com/vercel/next.js/blob/v16.2.6/packages/create-next-app/templates/app-tw/ts/app/favicon.ico). The following notice applies to the starter asset.

The MIT License (MIT)

Copyright (c) 2025 Vercel, Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
